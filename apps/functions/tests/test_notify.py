"""Tests for notify Lambda handler (DynamoDB Streams)."""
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


def _stream_record(new_status: str, old_status: str, email: str = 'user@example.com'):
    """Build a minimal DynamoDB Streams MODIFY record."""
    def _ddb_str(v):
        return {'S': v}

    return {
        'eventName': 'MODIFY',
        'dynamodb': {
            'NewImage': {
                'ideaId': _ddb_str('idea-1'),
                'status': _ddb_str(new_status),
                'submitterEmail': _ddb_str(email),
                'title': _ddb_str('Automated config sync'),
            },
            'OldImage': {
                'ideaId': _ddb_str('idea-1'),
                'status': _ddb_str(old_status),
                'submitterEmail': _ddb_str(email),
            },
        },
    }


def test_notify_on_status_change():
    """Status change triggers SES email to submitter."""
    mock_ses = MagicMock()

    with patch('handler.ses', mock_ses):
        from handler import handler
        handler({'Records': [_stream_record('under_review', 'submitted')]}, None)

    mock_ses.send_email.assert_called_once()
    call_kwargs = mock_ses.send_email.call_args[1]
    assert 'user@example.com' in call_kwargs['Destination']['ToAddresses']


def test_no_notify_same_status():
    """No email sent when status hasn't changed."""
    mock_ses = MagicMock()

    with patch('handler.ses', mock_ses):
        from handler import handler
        handler({'Records': [_stream_record('submitted', 'submitted')]}, None)

    mock_ses.send_email.assert_not_called()


def test_no_notify_missing_email():
    """No email sent when submitterEmail is absent."""
    mock_ses = MagicMock()

    with patch('handler.ses', mock_ses):
        from handler import handler
        handler({'Records': [_stream_record('done', 'in_progress', email='')]}, None)

    mock_ses.send_email.assert_not_called()


def test_ses_failure_raises_for_stream_retry():
    """SES failure re-raises so DynamoDB Streams retries the batch."""
    mock_ses = MagicMock()
    mock_ses.send_email.side_effect = Exception('SES error')

    with patch('handler.ses', mock_ses):
        from handler import handler
        with pytest.raises(Exception, match='SES error'):
            handler({'Records': [_stream_record('planned', 'under_review')]}, None)
