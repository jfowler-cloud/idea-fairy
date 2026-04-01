"""Tests for get_comments Lambda handler."""
import sys
import os
import pytest
from unittest.mock import MagicMock, patch

_HANDLER_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'get_comments'))

@pytest.fixture(autouse=True)
def _set_path():
    sys.path.insert(0, _HANDLER_DIR)
    yield
    if _HANDLER_DIR in sys.path:
        sys.path.remove(_HANDLER_DIR)


def _make_event(action='read', idea_id='idea-1', caller_id='user-1', caller_role='user', **kwargs):
    return {
        'action': action,
        'ideaId': idea_id,
        'callerId': caller_id,
        'callerContext': {'role': caller_role},
        **kwargs,
    }


# ── _idea_owned_by ────────────────────────────────────────────────────────────

def test_idea_owned_by_true():
    mock_table = MagicMock()
    mock_table.get_item.return_value = {'Item': {'submitterId': 'user-1'}}
    from handler import _idea_owned_by
    assert _idea_owned_by(mock_table, 'idea-1', 'user-1') is True


def test_idea_owned_by_false_wrong_owner():
    mock_table = MagicMock()
    mock_table.get_item.return_value = {'Item': {'submitterId': 'user-2'}}
    from handler import _idea_owned_by
    assert _idea_owned_by(mock_table, 'idea-1', 'user-1') is False


def test_idea_owned_by_false_no_item():
    mock_table = MagicMock()
    mock_table.get_item.return_value = {}
    from handler import _idea_owned_by
    assert _idea_owned_by(mock_table, 'idea-1', 'user-1') is False


# ── handler validation ────────────────────────────────────────────────────────

def test_missing_idea_id_returns_400():
    with patch('handler.dynamodb'):
        from handler import handler
        result = handler({'callerId': 'user-1'}, None)
    assert result['statusCode'] == 400


def test_missing_caller_id_returns_400():
    with patch('handler.dynamodb'):
        from handler import handler
        result = handler({'ideaId': 'idea-1'}, None)
    assert result['statusCode'] == 400


# ── user ownership check ──────────────────────────────────────────────────────

def test_user_not_owner_returns_403():
    mock_ideas = MagicMock()
    mock_ideas.get_item.return_value = {'Item': {'submitterId': 'other-user'}}
    mock_comments = MagicMock()

    with patch('handler.dynamodb') as mock_ddb:
        mock_ddb.Table.side_effect = [mock_ideas, mock_comments]
        from handler import handler
        result = handler(_make_event(caller_id='user-1', caller_role='user'), None)

    assert result['statusCode'] == 403


def test_admin_bypasses_ownership_check():
    """Admin role (from callerContext) skips ownership check and reads comments."""
    mock_ideas = MagicMock()
    mock_comments = MagicMock()
    mock_comments.query.return_value = {'Items': [{'commentId': 'c1'}]}

    with patch('handler.dynamodb') as mock_ddb:
        mock_ddb.Table.side_effect = [mock_ideas, mock_comments]
        from handler import handler
        result = handler(_make_event(caller_role='admin'), None)

    assert result['statusCode'] == 200
    mock_ideas.get_item.assert_not_called()  # ownership check skipped


# ── read action ───────────────────────────────────────────────────────────────

def test_read_returns_comments():
    mock_ideas = MagicMock()
    mock_ideas.get_item.return_value = {'Item': {'submitterId': 'user-1'}}
    mock_comments = MagicMock()
    mock_comments.query.return_value = {'Items': [{'commentId': 'c1', 'content': 'hello'}]}

    with patch('handler.dynamodb') as mock_ddb:
        mock_ddb.Table.side_effect = [mock_ideas, mock_comments]
        from handler import handler
        result = handler(_make_event(action='read'), None)

    assert result['statusCode'] == 200
    assert len(result['comments']) == 1


def test_read_returns_empty_when_no_items():
    mock_ideas = MagicMock()
    mock_ideas.get_item.return_value = {'Item': {'submitterId': 'user-1'}}
    mock_comments = MagicMock()
    mock_comments.query.return_value = {}  # no 'Items' key

    with patch('handler.dynamodb') as mock_ddb:
        mock_ddb.Table.side_effect = [mock_ideas, mock_comments]
        from handler import handler
        result = handler(_make_event(action='read'), None)

    assert result['statusCode'] == 200
    assert result['comments'] == []


# ── write action ──────────────────────────────────────────────────────────────

def test_write_creates_comment():
    mock_ideas = MagicMock()
    mock_ideas.get_item.return_value = {'Item': {'submitterId': 'user-1'}}
    mock_comments = MagicMock()

    mock_ulid = MagicMock()
    mock_ulid.new.return_value = 'ULID123'

    with patch('handler.dynamodb') as mock_ddb, patch.dict('sys.modules', {'ulid': mock_ulid}):
        mock_ddb.Table.side_effect = [mock_ideas, mock_comments]
        from handler import handler
        result = handler(_make_event(action='write', content='Great idea!'), None)

    assert result['statusCode'] == 200
    assert result['comment']['content'] == 'Great idea!'
    mock_comments.put_item.assert_called_once()


def test_write_empty_content_returns_400():
    mock_ideas = MagicMock()
    mock_ideas.get_item.return_value = {'Item': {'submitterId': 'user-1'}}
    mock_comments = MagicMock()

    mock_ulid = MagicMock()
    mock_ulid.new.return_value = 'ULID123'

    with patch('handler.dynamodb') as mock_ddb, patch.dict('sys.modules', {'ulid': mock_ulid}):
        mock_ddb.Table.side_effect = [mock_ideas, mock_comments]
        from handler import handler
        result = handler(_make_event(action='write', content='   '), None)

    assert result['statusCode'] == 400


def test_write_content_too_long_returns_400():
    """Content exceeding MAX_COMMENT_LENGTH returns 400."""
    mock_ideas = MagicMock()
    mock_ideas.get_item.return_value = {'Item': {'submitterId': 'user-1'}}
    mock_comments = MagicMock()

    mock_ulid = MagicMock()
    mock_ulid.new.return_value = 'ULID123'

    with patch('handler.dynamodb') as mock_ddb, patch.dict('sys.modules', {'ulid': mock_ulid}):
        mock_ddb.Table.side_effect = [mock_ideas, mock_comments]
        from handler import handler
        result = handler(_make_event(action='write', content='x' * 2001), None)

    assert result['statusCode'] == 400
    assert 'exceeds' in result['error']


def test_write_is_admin_note():
    """isAdminNote flag is stored on the comment."""
    mock_ideas = MagicMock()
    mock_ideas.get_item.return_value = {'Item': {'submitterId': 'user-1'}}
    mock_comments = MagicMock()

    mock_ulid = MagicMock()
    mock_ulid.new.return_value = 'ULID456'

    with patch('handler.dynamodb') as mock_ddb, patch.dict('sys.modules', {'ulid': mock_ulid}):
        mock_ddb.Table.side_effect = [mock_ideas, mock_comments]
        from handler import handler
        result = handler(_make_event(action='write', content='Admin note', isAdminNote=True), None)

    assert result['comment']['isAdminNote'] is True


# ── unknown action ────────────────────────────────────────────────────────────

def test_unknown_action_returns_400():
    mock_ideas = MagicMock()
    mock_ideas.get_item.return_value = {'Item': {'submitterId': 'user-1'}}
    mock_comments = MagicMock()

    with patch('handler.dynamodb') as mock_ddb:
        mock_ddb.Table.side_effect = [mock_ideas, mock_comments]
        from handler import handler
        result = handler(_make_event(action='delete'), None)

    assert result['statusCode'] == 400
    assert 'Unknown action' in result['error']
