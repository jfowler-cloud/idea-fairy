"""Tests for update_idea Lambda handler."""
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


def test_update_status_valid():
    """Valid status update returns 200 with updated item."""
    mock_table = MagicMock()
    mock_table.update_item.return_value = {'Attributes': {'ideaId': 'idea-1', 'status': 'under_review'}}

    with patch('handler.dynamodb') as mock_ddb:
        mock_ddb.Table.return_value = mock_table
        from handler import handler
        result = handler({'ideaId': 'idea-1', 'status': 'under_review'}, None)

    assert result['statusCode'] == 200
    assert result['idea']['status'] == 'under_review'


def test_update_invalid_status():
    """Invalid status value returns 400."""
    with patch('handler.dynamodb'):
        from handler import handler
        result = handler({'ideaId': 'idea-1', 'status': 'flying'}, None)
    assert result['statusCode'] == 400


def test_update_missing_idea_id():
    """Missing ideaId returns 400."""
    with patch('handler.dynamodb'):
        from handler import handler
        result = handler({'status': 'done'}, None)
    assert result['statusCode'] == 400


def test_update_priority_override():
    """Priority override is cast to int and saved."""
    mock_table = MagicMock()
    mock_table.update_item.return_value = {'Attributes': {'ideaId': 'idea-1', 'priorityOverride': 85}}

    with patch('handler.dynamodb') as mock_ddb:
        mock_ddb.Table.return_value = mock_table
        from handler import handler
        result = handler({'ideaId': 'idea-1', 'priorityOverride': '85'}, None)

    assert result['statusCode'] == 200
    call_kwargs = mock_table.update_item.call_args[1]
    assert call_kwargs['ExpressionAttributeValues'][':override'] == 85


def test_update_priority_override_clamped_high():
    """priorityOverride above 100 is clamped to 100."""
    mock_table = MagicMock()
    mock_table.update_item.return_value = {'Attributes': {}}

    with patch('handler.dynamodb') as mock_ddb:
        mock_ddb.Table.return_value = mock_table
        from handler import handler
        handler({'ideaId': 'idea-1', 'priorityOverride': 9999}, None)

    call_kwargs = mock_table.update_item.call_args[1]
    assert call_kwargs['ExpressionAttributeValues'][':override'] == 100


def test_update_priority_override_clamped_low():
    """priorityOverride below 0 is clamped to 0."""
    mock_table = MagicMock()
    mock_table.update_item.return_value = {'Attributes': {}}

    with patch('handler.dynamodb') as mock_ddb:
        mock_ddb.Table.return_value = mock_table
        from handler import handler
        handler({'ideaId': 'idea-1', 'priorityOverride': -50}, None)

    call_kwargs = mock_table.update_item.call_args[1]
    assert call_kwargs['ExpressionAttributeValues'][':override'] == 0
