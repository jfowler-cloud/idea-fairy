"""Tests for update_context Lambda handler."""
import sys
import os
import pytest
from unittest.mock import MagicMock, patch

_HANDLER_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'update_context'))

@pytest.fixture(autouse=True)
def _set_path():
    sys.path.insert(0, _HANDLER_DIR)
    yield
    if _HANDLER_DIR in sys.path:
        sys.path.remove(_HANDLER_DIR)

VALID_WEIGHTS = {'alignment': 0.40, 'impact': 0.30, 'effort': 0.20, 'urgency': 0.10}


def _make_event(**kwargs):
    base = {
        'kpis': [],
        'initiatives': [],
        'priorityWeights': VALID_WEIGHTS,
        'planningWindow': 'Q2 2026',
        'notes': '',
        'createdBy': 'user-1',
    }
    base.update(kwargs)
    return base


def _make_mock_table():
    mock_table = MagicMock()
    mock_table.get_item.return_value = {}
    return mock_table


# ── weight validation ─────────────────────────────────────────────────────────

def test_invalid_weights_returns_400():
    """Weights that don't sum to 1.0 return 400."""
    with patch('handler.dynamodb'), patch('handler.lambda_client'):
        from handler import handler
        result = handler(_make_event(priorityWeights={'alignment': 0.5, 'impact': 0.5, 'effort': 0.5, 'urgency': 0.5}), None)
    assert result['statusCode'] == 400
    assert 'sum to 1.0' in result['error']


def test_valid_weights_boundary():
    """Weights within 0.01 tolerance of 1.0 are accepted."""
    mock_table = _make_mock_table()

    with patch('handler.dynamodb') as mock_ddb, patch('handler.lambda_client'):
        mock_ddb.Table.return_value = mock_table
        mock_ddb.meta.client.transact_write_items = MagicMock()
        from handler import handler
        # 0.999 is within tolerance
        result = handler(_make_event(priorityWeights={'alignment': 0.40, 'impact': 0.30, 'effort': 0.20, 'urgency': 0.099}), None)
    assert result['statusCode'] == 200


# ── version numbering ─────────────────────────────────────────────────────────

def test_first_context_is_version_1():
    """When no CONFIG item exists, new context is version 1."""
    mock_table = _make_mock_table()

    with patch('handler.dynamodb') as mock_ddb, patch('handler.lambda_client'):
        mock_ddb.Table.return_value = mock_table
        mock_ddb.meta.client.transact_write_items = MagicMock()
        from handler import handler
        result = handler(_make_event(), None)

    assert result['version'] == 1


def test_subsequent_context_increments_version():
    """Version increments from the previous active context."""
    mock_table = MagicMock()
    mock_table.get_item.side_effect = [
        {'Item': {'contextId': 'CONFIG', 'activeContextId': 'ctx-prev'}},
        {'Item': {'contextId': 'ctx-prev', 'version': 4}},
    ]

    with patch('handler.dynamodb') as mock_ddb, patch('handler.lambda_client'):
        mock_ddb.Table.return_value = mock_table
        mock_ddb.meta.client.transact_write_items = MagicMock()
        from handler import handler
        result = handler(_make_event(), None)

    assert result['version'] == 5


def test_context_id_is_uuid():
    """Returned contextId is a valid UUID."""
    mock_table = _make_mock_table()

    with patch('handler.dynamodb') as mock_ddb, patch('handler.lambda_client'):
        mock_ddb.Table.return_value = mock_table
        mock_ddb.meta.client.transact_write_items = MagicMock()
        from handler import handler
        result = handler(_make_event(), None)

    assert len(result['contextId']) == 36


# ── DynamoDB writes ───────────────────────────────────────────────────────────

def test_writes_versioned_item_and_config_pointer_atomically():
    """Uses transact_write_items with both the versioned context item and CONFIG pointer."""
    mock_table = _make_mock_table()
    mock_transact = MagicMock()

    with patch('handler.dynamodb') as mock_ddb, patch('handler.lambda_client'):
        mock_ddb.Table.return_value = mock_table
        mock_ddb.meta.client.transact_write_items = mock_transact
        from handler import handler
        result = handler(_make_event(), None)

    mock_transact.assert_called_once()
    items = mock_transact.call_args[1]['Items']
    assert len(items) == 2
    context_ids = [i['Put']['Item']['contextId']['S'] for i in items]
    assert 'CONFIG' in context_ids
    assert result['contextId'] in context_ids


# ── Lambda invocation (prioritization re-rank) ───────────────────────────────

def test_invokes_prioritization_lambda_when_env_set():
    """Invokes prioritization Lambda (async) when PRIORITIZATION_FUNCTION_NAME is set."""
    mock_table = _make_mock_table()
    mock_lambda = MagicMock()

    with patch('handler.dynamodb') as mock_ddb, patch('handler.lambda_client', mock_lambda), \
         patch.dict(os.environ, {'PRIORITIZATION_FUNCTION_NAME': 'IF-PrioritizationAgent'}):
        mock_ddb.Table.return_value = mock_table
        mock_ddb.meta.client.transact_write_items = MagicMock()
        from handler import handler
        handler(_make_event(), None)

    mock_lambda.invoke.assert_called_once()
    call_kwargs = mock_lambda.invoke.call_args[1]
    assert call_kwargs['FunctionName'] == 'IF-PrioritizationAgent'
    assert call_kwargs['InvocationType'] == 'Event'


def test_skips_prioritization_when_env_missing():
    """Skips prioritization invocation when PRIORITIZATION_FUNCTION_NAME is empty."""
    mock_table = _make_mock_table()
    mock_lambda = MagicMock()

    with patch('handler.dynamodb') as mock_ddb, \
         patch('handler.lambda_client', mock_lambda), \
         patch.dict(os.environ, {'PRIORITIZATION_FUNCTION_NAME': ''}):
        mock_ddb.Table.return_value = mock_table
        mock_ddb.meta.client.transact_write_items = MagicMock()
        from handler import handler
        handler(_make_event(), None)

    mock_lambda.invoke.assert_not_called()


def test_prioritization_failure_does_not_raise():
    """Prioritization Lambda invocation failure is logged but does not raise."""
    mock_table = _make_mock_table()
    mock_lambda = MagicMock()
    from botocore.exceptions import ClientError
    mock_lambda.invoke.side_effect = ClientError(
        {'Error': {'Code': 'ServiceException', 'Message': 'Lambda invoke error'}}, 'Invoke'
    )

    with patch('handler.dynamodb') as mock_ddb, patch('handler.lambda_client', mock_lambda), \
         patch.dict(os.environ, {'PRIORITIZATION_FUNCTION_NAME': 'IF-PrioritizationAgent'}):
        mock_ddb.Table.return_value = mock_table
        mock_ddb.meta.client.transact_write_items = MagicMock()
        from handler import handler
        result = handler(_make_event(), None)

    assert result['statusCode'] == 200  # still succeeds


# ── previous context version fallback ────────────────────────────────────────

def test_version_defaults_to_0_when_prev_has_no_version():
    """If previous context item has no 'version' field, defaults to 0 → new version is 1."""
    mock_table = MagicMock()
    mock_table.get_item.side_effect = [
        {'Item': {'contextId': 'CONFIG', 'activeContextId': 'ctx-old'}},
        {'Item': {'contextId': 'ctx-old'}},  # no 'version' key
    ]

    with patch('handler.dynamodb') as mock_ddb, patch('handler.lambda_client'):
        mock_ddb.Table.return_value = mock_table
        mock_ddb.meta.client.transact_write_items = MagicMock()
        from handler import handler
        result = handler(_make_event(), None)

    assert result['version'] == 1


def test_kpis_and_initiatives_serialized_in_transaction():
    """KPIs and initiatives with nested dicts are serialized into the transact_write_items call."""
    mock_table = _make_mock_table()
    mock_transact = MagicMock()

    kpis = [{'id': 'k1', 'title': 'Reduce deploy time', 'description': 'Cut by 30%', 'weight': 0.6}]
    initiatives = [{'id': 'i1', 'title': 'Zero-touch', 'description': 'Automate deploys', 'quarter': 'Q2', 'weight': 0.4}]

    with patch('handler.dynamodb') as mock_ddb, patch('handler.lambda_client'):
        mock_ddb.Table.return_value = mock_table
        mock_ddb.meta.client.transact_write_items = mock_transact
        from handler import handler
        result = handler(_make_event(kpis=kpis, initiatives=initiatives), None)

    assert result['statusCode'] == 200
    mock_transact.assert_called_once()
    items = mock_transact.call_args[1]['Items']
    # The versioned item should have kpis and initiatives serialized
    versioned_item = next(i['Put']['Item'] for i in items if i['Put']['Item']['contextId']['S'] != 'CONFIG')
    assert 'kpis' in versioned_item
    assert 'initiatives' in versioned_item


def test_to_decimal_converts_nested_structures():
    """to_decimal handles nested dicts and lists of floats."""
    with patch('handler.dynamodb'), patch('handler.lambda_client'):
        from handler import to_decimal
        from decimal import Decimal
        result = to_decimal({'weight': 0.4, 'nested': {'val': 0.1}, 'items': [0.2, 0.3]})
    assert result['weight'] == Decimal('0.4')
    assert result['nested']['val'] == Decimal('0.1')
    assert result['items'][0] == Decimal('0.2')


def test_to_ddb_covers_all_branches():
    """_to_ddb covers nested dicts, lists, bools, strings, numbers, and fallback."""
    with patch('handler.dynamodb'), patch('handler.lambda_client'):
        from handler import _to_ddb

    # string
    assert _to_ddb('hello') == {'S': 'hello'}

    # bool (must be checked before int since bool is subclass of int)
    assert _to_ddb(True) == {'BOOL': True}

    # number
    assert _to_ddb(3.14) == {'N': '3.14'}
    assert _to_ddb(42) == {'N': '42'}

    # nested dict
    result = _to_ddb({'nested': {'key': 'val'}, 'items': ['a', 'b'], 'flag': True, 'num': 42})
    assert result == {'M': {
        'nested': {'M': {'key': {'S': 'val'}}},
        'items': {'L': [{'S': 'a'}, {'S': 'b'}]},
        'flag': {'BOOL': True},
        'num': {'N': '42'},
    }}

    # list
    assert _to_ddb(['a', 'b']) == {'L': [{'S': 'a'}, {'S': 'b'}]}

    # fallback (non-standard type) → string
    assert _to_ddb(None) == {'S': 'None'}
