"""Tests for shared db helpers."""
import sys
import os
import pytest
from unittest.mock import MagicMock, patch

_HANDLER_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'shared'))

@pytest.fixture(autouse=True)
def _set_path():
    sys.path.insert(0, _HANDLER_DIR)
    yield
    if _HANDLER_DIR in sys.path:
        sys.path.remove(_HANDLER_DIR)


# ── get_table ─────────────────────────────────────────────────────────────────

def test_get_table_returns_table():
    mock_table = MagicMock()
    with patch('db.dynamodb') as mock_ddb:
        mock_ddb.Table.return_value = mock_table
        from db import get_table
        result = get_table('IF-Ideas')
    mock_ddb.Table.assert_called_once_with('IF-Ideas')
    assert result is mock_table


# ── get_active_context ────────────────────────────────────────────────────────

def test_get_active_context_no_config_item():
    """Returns None when CONFIG item doesn't exist."""
    mock_table = MagicMock()
    mock_table.get_item.return_value = {}  # no 'Item' key

    with patch('db.get_table', return_value=mock_table):
        from db import get_active_context
        result = get_active_context()
    assert result is None


def test_get_active_context_no_active_id():
    """Returns None when CONFIG item exists but has no activeContextId."""
    mock_table = MagicMock()
    mock_table.get_item.return_value = {'Item': {'contextId': 'CONFIG'}}  # no activeContextId

    with patch('db.get_table', return_value=mock_table):
        from db import get_active_context
        result = get_active_context()
    assert result is None


def test_get_active_context_returns_context():
    """Returns the active context item when CONFIG pointer is set."""
    mock_table = MagicMock()
    context_item = {'contextId': 'ctx-1', 'kpis': [], 'initiatives': []}
    mock_table.get_item.side_effect = [
        {'Item': {'contextId': 'CONFIG', 'activeContextId': 'ctx-1'}},
        {'Item': context_item},
    ]

    with patch('db.get_table', return_value=mock_table):
        from db import get_active_context
        result = get_active_context()
    assert result == context_item
    assert mock_table.get_item.call_count == 2


def test_get_active_context_missing_context_item():
    """Returns None when the pointed-to context item doesn't exist."""
    mock_table = MagicMock()
    mock_table.get_item.side_effect = [
        {'Item': {'contextId': 'CONFIG', 'activeContextId': 'ctx-missing'}},
        {},  # context item not found
    ]

    with patch('db.get_table', return_value=mock_table):
        from db import get_active_context
        result = get_active_context()
    assert result is None


# ── get_ideas_by_status ───────────────────────────────────────────────────────

def test_get_ideas_by_status_returns_items():
    mock_table = MagicMock()
    mock_table.query.return_value = {'Items': [{'ideaId': 'idea-1', 'status': 'submitted'}]}

    with patch('db.get_table', return_value=mock_table):
        from db import get_ideas_by_status
        result = get_ideas_by_status('submitted')
    assert len(result) == 1
    assert result[0]['ideaId'] == 'idea-1'


def test_get_ideas_by_status_empty():
    mock_table = MagicMock()
    mock_table.query.return_value = {}  # no 'Items' key

    with patch('db.get_table', return_value=mock_table):
        from db import get_ideas_by_status
        result = get_ideas_by_status('done')
    assert result == []
