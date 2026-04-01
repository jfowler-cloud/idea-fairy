"""Tests for submit_idea Lambda handler."""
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


def _make_event(raw_pain_point='Deploy takes 20 minutes', submitter_id='user-1'):
    return {
        'submitterId': submitter_id,
        'submitterEmail': 'user@example.com',
        'submitterName': 'Test User',
        'rawPainPoint': raw_pain_point,
    }


def test_submit_idea_success():
    """Valid submission creates a stub item and starts the enrichment workflow."""
    mock_table = MagicMock()
    mock_table.query.return_value = {'Items': []}  # no recent submissions
    mock_sfn = MagicMock()

    with patch('handler.dynamodb') as mock_ddb, patch('handler.sfn', mock_sfn):
        mock_ddb.Table.return_value = mock_table
        from handler import handler
        result = handler(_make_event(), None)

    assert result['statusCode'] == 200
    assert 'ideaId' in result
    mock_table.put_item.assert_called_once()
    mock_sfn.start_execution.assert_called_once()


def test_submit_idea_missing_fields():
    """Missing required fields returns 400."""
    with patch('handler.dynamodb'), patch('handler.sfn'):
        from handler import handler
        result = handler({'submitterId': 'user-1'}, None)
    assert result['statusCode'] == 400


def test_submit_idea_too_long():
    """Pain point exceeding max length returns 400."""
    with patch('handler.dynamodb'), patch('handler.sfn'):
        from handler import handler
        result = handler(_make_event(raw_pain_point='x' * 2001), None)
    assert result['statusCode'] == 400


def test_submit_idea_rate_limited():
    """Submitter with a recent submission gets 429."""
    mock_table = MagicMock()
    mock_table.query.return_value = {'Items': [{'ideaId': 'existing'}]}

    with patch('handler.dynamodb') as mock_ddb, patch('handler.sfn'):
        mock_ddb.Table.return_value = mock_table
        from handler import handler
        result = handler(_make_event(), None)

    assert result['statusCode'] == 429
