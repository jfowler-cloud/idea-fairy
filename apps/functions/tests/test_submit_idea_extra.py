"""Additional coverage for submit_idea — _rate_limit_ok and edge cases."""
import sys
import os
import pytest
from unittest.mock import MagicMock, patch

_HANDLER_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'submit_idea'))

@pytest.fixture(autouse=True)
def _set_path():
    sys.path.insert(0, _HANDLER_DIR)
    yield
    if _HANDLER_DIR in sys.path:
        sys.path.remove(_HANDLER_DIR)


def test_rate_limit_ok_true_when_no_recent():
    """_rate_limit_ok returns True when no recent submissions exist."""
    mock_table = MagicMock()
    mock_table.query.return_value = {'Items': []}
    from handler import _rate_limit_ok
    assert _rate_limit_ok(mock_table, 'user-1', 5) is True


def test_rate_limit_ok_false_when_recent_exists():
    """_rate_limit_ok returns False when a recent submission exists."""
    mock_table = MagicMock()
    mock_table.query.return_value = {'Items': [{'ideaId': 'existing'}]}
    from handler import _rate_limit_ok
    assert _rate_limit_ok(mock_table, 'user-1', 5) is False


def test_submit_idea_missing_submitter_id_only():
    """Missing submitterId with present rawPainPoint returns 400."""
    with patch('handler.dynamodb'), patch('handler.sfn'):
        from handler import handler
        result = handler({'rawPainPoint': 'something'}, None)
    assert result['statusCode'] == 400


def test_submit_idea_missing_pain_point_only():
    """Missing rawPainPoint with present submitterId returns 400."""
    with patch('handler.dynamodb'), patch('handler.sfn'):
        from handler import handler
        result = handler({'submitterId': 'user-1'}, None)
    assert result['statusCode'] == 400


def test_submit_idea_whitespace_only_pain_point():
    """Whitespace-only rawPainPoint is treated as empty → 400."""
    with patch('handler.dynamodb'), patch('handler.sfn'):
        from handler import handler
        result = handler({'submitterId': 'user-1', 'rawPainPoint': '   '}, None)
    assert result['statusCode'] == 400


def test_submit_idea_exact_max_length_is_ok():
    """Pain point at exactly max length is accepted."""
    mock_table = MagicMock()
    mock_table.query.return_value = {'Items': []}
    mock_sfn = MagicMock()

    with patch('handler.dynamodb') as mock_ddb, patch('handler.sfn', mock_sfn):
        mock_ddb.Table.return_value = mock_table
        from handler import handler
        result = handler({'submitterId': 'user-1', 'rawPainPoint': 'x' * 2000}, None)

    assert result['statusCode'] == 200


def test_submit_idea_stores_all_fields():
    """put_item is called with all expected fields."""
    mock_table = MagicMock()
    mock_table.query.return_value = {'Items': []}
    mock_sfn = MagicMock()

    with patch('handler.dynamodb') as mock_ddb, patch('handler.sfn', mock_sfn):
        mock_ddb.Table.return_value = mock_table
        from handler import handler
        handler({
            'submitterId': 'user-1',
            'submitterEmail': 'user@example.com',
            'submitterName': 'Alice',
            'rawPainPoint': 'Deploy is slow',
        }, None)

    item = mock_table.put_item.call_args[1]['Item']
    assert item['submitterId'] == 'user-1'
    assert item['submitterEmail'] == 'user@example.com'
    assert item['submitterName'] == 'Alice'
    assert item['status'] == 'pending'
    assert 'ideaId' in item
    assert 'createdAt' in item
