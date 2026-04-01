"""Additional coverage for notify handler — all status messages, INSERT events, admin notes."""
import sys
import os
import pytest
from unittest.mock import MagicMock, patch

_HANDLER_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'notify'))

@pytest.fixture(autouse=True)
def _set_path():
    sys.path.insert(0, _HANDLER_DIR)
    yield
    if _HANDLER_DIR in sys.path:
        sys.path.remove(_HANDLER_DIR)


def _ddb_str(v):
    return {'S': v}


def _stream_record(new_status, old_status, event_name='MODIFY', email='user@example.com',
                   title=None, raw_pain_point=None, admin_notes=None):
    new_image = {
        'ideaId': _ddb_str('idea-1'),
        'status': _ddb_str(new_status),
        'submitterEmail': _ddb_str(email),
    }
    if title:
        new_image['title'] = _ddb_str(title)
    if raw_pain_point:
        new_image['rawPainPoint'] = _ddb_str(raw_pain_point)
    if admin_notes:
        new_image['adminNotes'] = _ddb_str(admin_notes)

    return {
        'eventName': event_name,
        'dynamodb': {
            'NewImage': new_image,
            'OldImage': {
                'ideaId': _ddb_str('idea-1'),
                'status': _ddb_str(old_status),
            },
        },
    }


# ── All status transitions ────────────────────────────────────────────────────

@pytest.mark.parametrize('new_status,old_status', [
    ('submitted', 'pending'),
    ('under_review', 'submitted'),
    ('planned', 'under_review'),
    ('in_progress', 'planned'),
    ('done', 'in_progress'),
    ('rejected', 'under_review'),
    ('archived', 'submitted'),
])
def test_all_known_status_transitions_send_email(new_status, old_status):
    mock_ses = MagicMock()
    with patch('handler.ses', mock_ses):
        from handler import handler
        handler({'Records': [_stream_record(new_status, old_status)]}, None)
    mock_ses.send_email.assert_called_once()


def test_unknown_status_uses_fallback_message():
    """Unknown status uses generic fallback subject/body."""
    mock_ses = MagicMock()
    with patch('handler.ses', mock_ses):
        from handler import handler
        handler({'Records': [_stream_record('custom_status', 'submitted')]}, None)
    mock_ses.send_email.assert_called_once()
    subject = mock_ses.send_email.call_args[1]['Message']['Subject']['Data']
    assert 'Update on your idea' in subject


# ── INSERT events ─────────────────────────────────────────────────────────────

def test_insert_event_with_status_change_sends_email():
    """INSERT events are processed (new idea with status set)."""
    mock_ses = MagicMock()
    with patch('handler.ses', mock_ses):
        from handler import handler
        handler({'Records': [_stream_record('pending', '', event_name='INSERT')]}, None)
    # INSERT with same status (empty → empty) won't send; with different statuses it will
    # Here old_status='' and new_status='pending' → different → sends
    mock_ses.send_email.assert_called_once()


def test_remove_event_is_skipped():
    """REMOVE events are ignored."""
    mock_ses = MagicMock()
    with patch('handler.ses', mock_ses):
        from handler import handler
        handler({'Records': [_stream_record('done', 'in_progress', event_name='REMOVE')]}, None)
    mock_ses.send_email.assert_not_called()


# ── Title fallback ────────────────────────────────────────────────────────────

def test_uses_raw_pain_point_when_no_title():
    """Falls back to rawPainPoint when title is absent."""
    mock_ses = MagicMock()
    with patch('handler.ses', mock_ses):
        from handler import handler
        handler({'Records': [_stream_record('submitted', 'pending', raw_pain_point='Deploy is slow')]}, None)
    mock_ses.send_email.assert_called_once()
    html_body = mock_ses.send_email.call_args[1]['Message']['Body']['Html']['Data']
    assert 'Deploy is slow' in html_body


def test_uses_default_title_when_neither_present():
    """Falls back to 'your idea' when both title and rawPainPoint are absent."""
    mock_ses = MagicMock()
    with patch('handler.ses', mock_ses):
        from handler import handler
        handler({'Records': [_stream_record('submitted', 'pending')]}, None)
    mock_ses.send_email.assert_called_once()
    html_body = mock_ses.send_email.call_args[1]['Message']['Body']['Html']['Data']
    assert 'your idea' in html_body


# ── Admin notes ───────────────────────────────────────────────────────────────

def test_admin_notes_included_in_email():
    """Admin notes are included in the email body when present."""
    mock_ses = MagicMock()
    with patch('handler.ses', mock_ses):
        from handler import handler
        handler({'Records': [_stream_record('planned', 'under_review', admin_notes='Scheduled for Q3')]}, None)
    html_body = mock_ses.send_email.call_args[1]['Message']['Body']['Html']['Data']
    assert 'Scheduled for Q3' in html_body


def test_no_admin_notes_section_when_absent():
    """No admin notes section when adminNotes is not set."""
    mock_ses = MagicMock()
    with patch('handler.ses', mock_ses):
        from handler import handler
        handler({'Records': [_stream_record('planned', 'under_review')]}, None)
    html_body = mock_ses.send_email.call_args[1]['Message']['Body']['Html']['Data']
    assert 'Note from admin' not in html_body


# ── Empty records ─────────────────────────────────────────────────────────────

def test_empty_records_list():
    """Empty Records list is handled gracefully."""
    mock_ses = MagicMock()
    with patch('handler.ses', mock_ses):
        from handler import handler
        handler({'Records': []}, None)
    mock_ses.send_email.assert_not_called()


def test_multiple_records_sends_multiple_emails():
    """Multiple records in one batch each trigger an email."""
    mock_ses = MagicMock()
    records = [
        _stream_record('under_review', 'submitted', email='a@example.com'),
        _stream_record('planned', 'under_review', email='b@example.com'),
    ]
    with patch('handler.ses', mock_ses):
        from handler import handler
        handler({'Records': records}, None)
    assert mock_ses.send_email.call_count == 2


# ── _deserialize ──────────────────────────────────────────────────────────────

def test_deserialize_handles_various_types():
    """_deserialize correctly converts DynamoDB typed values."""
    from handler import _deserialize
    result = _deserialize({
        'name': {'S': 'Alice'},
        'count': {'N': '42'},
        'active': {'BOOL': True},
    })
    assert result['name'] == 'Alice'
    assert result['count'] == 42
    assert result['active'] is True
