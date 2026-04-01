"""Tests for Idea Enrichment agent tools."""
import sys
import os
import pytest
from unittest.mock import MagicMock, patch

_HANDLER_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'idea_enrichment'))

@pytest.fixture(autouse=True)
def _set_path():
    sys.path.insert(0, _HANDLER_DIR)
    yield
    if _HANDLER_DIR in sys.path:
        sys.path.remove(_HANDLER_DIR)


def test_effort_score_mapping():
    """Effort strings map to correct numeric scores."""
    from tools import EFFORT_SCORE_MAP
    assert EFFORT_SCORE_MAP['small'] == 25
    assert EFFORT_SCORE_MAP['medium'] == 50
    assert EFFORT_SCORE_MAP['large'] == 75
    assert EFFORT_SCORE_MAP['xl'] == 100


def test_save_enriched_idea_success():
    """save_enriched_idea writes to DynamoDB and returns success message."""
    mock_table = MagicMock()
    mock_table.update_item.return_value = {}

    with patch('tools.get_table', return_value=mock_table):
        from tools import save_enriched_idea
        result = save_enriched_idea(
            idea_id='idea-123',
            title='Automated config sync',
            description='Problem: manual config updates...',
            category='developer_experience',
            effort='medium',
            impact_score=80,
            urgency_score=70,
            affected_teams=['platform', 'backend'],
            estimated_time_saved='2h/week per engineer',
            initiative_alignment=['init-1'],
            alignment_tags=['Zero-touch deployments'],
        )
    assert 'idea-123' in result
    mock_table.update_item.assert_called_once()


def test_save_enriched_idea_idempotent():
    """save_enriched_idea is a no-op if enrichedAt already exists (prevents double-enrichment)."""
    mock_table = MagicMock()
    mock_table.update_item.side_effect = mock_table.meta.client.exceptions.ConditionalCheckFailedException(
        {'Error': {'Code': 'ConditionalCheckFailedException', 'Message': 'condition failed'}},
        'UpdateItem',
    )

    with patch('tools.get_table', return_value=mock_table):
        with patch('tools.dynamodb') as mock_ddb:
            mock_ddb.meta.client.exceptions.ConditionalCheckFailedException = type(
                'ConditionalCheckFailedException', (Exception,), {}
            )
            mock_table.update_item.side_effect = mock_ddb.meta.client.exceptions.ConditionalCheckFailedException()
            from tools import save_enriched_idea
            result = save_enriched_idea(
                idea_id='idea-123',
                title='Test',
                description='desc',
                category='tooling',
                effort='small',
                impact_score=50,
                urgency_score=50,
                affected_teams=[],
                estimated_time_saved='1h/week',
                initiative_alignment=[],
                alignment_tags=[],
            )
    assert 'already enriched' in result


def test_get_leadership_context_no_context():
    """get_leadership_context returns empty defaults when no context is set."""
    with patch('tools.get_active_context', return_value=None):
        from tools import get_leadership_context
        result = get_leadership_context()
    assert result['kpis'] == []
    assert result['initiatives'] == []


def test_get_leadership_context_with_data():
    """get_leadership_context returns KPIs and initiatives from active context."""
    mock_context = {
        'kpis': [{'id': 'kpi-1', 'title': 'Reduce deploy time'}],
        'initiatives': [{'id': 'init-1', 'title': 'Zero-touch deployments'}],
        'planningWindow': 'Q2 2026',
    }
    with patch('tools.get_active_context', return_value=mock_context):
        from tools import get_leadership_context
        result = get_leadership_context()
    assert len(result['kpis']) == 1
    assert result['planningWindow'] == 'Q2 2026'
