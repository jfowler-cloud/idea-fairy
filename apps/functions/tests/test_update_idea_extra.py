"""Additional coverage for update_idea — all optional fields and edge cases."""
import sys
import os
import pytest
from unittest.mock import MagicMock, patch

_HANDLER_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'update_idea'))

@pytest.fixture(autouse=True)
def _set_path():
    sys.path.insert(0, _HANDLER_DIR)
    yield
    if _HANDLER_DIR in sys.path:
        sys.path.remove(_HANDLER_DIR)


def _patched_handler(event):
    mock_table = MagicMock()
    mock_table.update_item.return_value = {'Attributes': {}}
    with patch('handler.dynamodb') as mock_ddb:
        mock_ddb.Table.return_value = mock_table
        from handler import handler
        return handler(event, None), mock_table


def test_update_admin_notes():
    result, mock_table = _patched_handler({'ideaId': 'idea-1', 'adminNotes': 'Looks good'})
    assert result['statusCode'] == 200
    kwargs = mock_table.update_item.call_args[1]
    assert ':notes' in kwargs['ExpressionAttributeValues']
    assert kwargs['ExpressionAttributeValues'][':notes'] == 'Looks good'


def test_update_admin_notes_too_long():
    result, _ = _patched_handler({'ideaId': 'idea-1', 'adminNotes': 'x' * 2001})
    assert result['statusCode'] == 400
    assert 'adminNotes' in result['error']


def test_update_estimated_timeline():
    result, mock_table = _patched_handler({'ideaId': 'idea-1', 'estimatedTimeline': 'Q3 2026'})
    assert result['statusCode'] == 200
    kwargs = mock_table.update_item.call_args[1]
    assert ':timeline' in kwargs['ExpressionAttributeValues']


def test_update_estimated_timeline_too_long():
    result, _ = _patched_handler({'ideaId': 'idea-1', 'estimatedTimeline': 'x' * 501})
    assert result['statusCode'] == 400
    assert 'estimatedTimeline' in result['error']


def test_update_rejection_reason():
    result, mock_table = _patched_handler({'ideaId': 'idea-1', 'rejectionReason': 'Out of scope'})
    assert result['statusCode'] == 200
    kwargs = mock_table.update_item.call_args[1]
    assert ':reason' in kwargs['ExpressionAttributeValues']


def test_update_rejection_reason_too_long():
    result, _ = _patched_handler({'ideaId': 'idea-1', 'rejectionReason': 'x' * 501})
    assert result['statusCode'] == 400
    assert 'rejectionReason' in result['error']


def test_update_duplicate_of():
    result, mock_table = _patched_handler({'ideaId': 'idea-1', 'duplicateOf': 'idea-original'})
    assert result['statusCode'] == 200
    kwargs = mock_table.update_item.call_args[1]
    assert ':dup' in kwargs['ExpressionAttributeValues']


def test_update_no_expr_names_when_no_status():
    """ExpressionAttributeNames is omitted when status is not being updated."""
    result, mock_table = _patched_handler({'ideaId': 'idea-1', 'adminNotes': 'note'})
    kwargs = mock_table.update_item.call_args[1]
    assert 'ExpressionAttributeNames' not in kwargs


def test_update_expr_names_present_when_status_updated():
    """ExpressionAttributeNames is included when status is updated (reserved word)."""
    result, mock_table = _patched_handler({'ideaId': 'idea-1', 'status': 'done'})
    kwargs = mock_table.update_item.call_args[1]
    assert 'ExpressionAttributeNames' in kwargs
    assert kwargs['ExpressionAttributeNames']['#st'] == 'status'


def test_update_all_valid_statuses():
    """All valid status values are accepted."""
    valid = ['submitted', 'under_review', 'planned', 'in_progress', 'done', 'rejected', 'archived']
    for status in valid:
        result, _ = _patched_handler({'ideaId': 'idea-1', 'status': status})
        assert result['statusCode'] == 200, f"Expected 200 for status={status}"


def test_update_only_updated_at_when_no_fields():
    """When no optional fields are provided, only updatedAt is set."""
    result, mock_table = _patched_handler({'ideaId': 'idea-1'})
    assert result['statusCode'] == 200
    kwargs = mock_table.update_item.call_args[1]
    assert kwargs['UpdateExpression'] == 'SET updatedAt=:now'
