"""Tests for Prioritization agent tools."""
import sys
import os
import json
import pytest
from unittest.mock import MagicMock, patch

_HANDLER_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'prioritization'))

@pytest.fixture(autouse=True)
def _set_path():
    sys.path.insert(0, _HANDLER_DIR)
    yield
    if _HANDLER_DIR in sys.path:
        sys.path.remove(_HANDLER_DIR)


# ── get_all_active_ideas ──────────────────────────────────────────────────────

def test_get_all_active_ideas_merges_statuses():
    """Queries all 4 active statuses and deduplicates by ideaId."""
    ideas_by_status = {
        'submitted': [{'ideaId': 'a'}, {'ideaId': 'b'}],
        'under_review': [{'ideaId': 'b'}, {'ideaId': 'c'}],  # 'b' is a duplicate
        'planned': [{'ideaId': 'd'}],
        'in_progress': [],
    }

    def mock_get_by_status(status):
        return ideas_by_status.get(status, [])

    with patch('tools.get_ideas_by_status', side_effect=mock_get_by_status):
        from tools import get_all_active_ideas
        result = get_all_active_ideas()

    assert len(result) == 4
    ids = [i['ideaId'] for i in result]
    assert ids.count('b') == 1  # deduplicated


def test_get_all_active_ideas_empty():
    """Returns empty list when no active ideas exist."""
    with patch('tools.get_ideas_by_status', return_value=[]):
        from tools import get_all_active_ideas
        result = get_all_active_ideas()
    assert result == []


def test_get_all_active_ideas_skips_items_without_id():
    """Ideas without ideaId are skipped."""
    with patch('tools.get_ideas_by_status', return_value=[{'title': 'no id'}]):
        from tools import get_all_active_ideas
        result = get_all_active_ideas()
    assert result == []


# ── get_leadership_context ────────────────────────────────────────────────────

def test_get_leadership_context_no_context():
    """Returns defaults when no active context exists."""
    with patch('tools.get_active_context', return_value=None):
        from tools import get_leadership_context
        result = get_leadership_context()
    assert result['kpis'] == []
    assert result['initiatives'] == []
    assert result['priorityWeights']['alignment'] == 0.40


def test_get_leadership_context_with_data():
    """Returns the full context when one exists."""
    ctx = {'kpis': [{'id': 'k1'}], 'initiatives': [], 'priorityWeights': {}, 'planningWindow': 'Q3'}
    with patch('tools.get_active_context', return_value=ctx):
        from tools import get_leadership_context
        result = get_leadership_context()
    assert result is ctx


# ── score_idea_alignment ──────────────────────────────────────────────────────

def _make_bedrock_response(payload: dict) -> MagicMock:
    mock_resp = MagicMock()
    mock_resp['body'].read.return_value = json.dumps({
        'content': [{'text': json.dumps(payload)}]
    }).encode()
    return mock_resp


def test_score_idea_alignment_uses_description_when_present():
    """Uses description_or_none over raw_pain_point when provided."""
    mock_bedrock = MagicMock()
    mock_bedrock.invoke_model.return_value = _make_bedrock_response(
        {'kpiScores': {'k1': 80}, 'matchedInitiativeIds': ['i1']}
    )

    with patch('tools.bedrock', mock_bedrock):
        from tools import score_idea_alignment
        result = score_idea_alignment(
            idea_id='idea-1',
            raw_pain_point='fallback text',
            description_or_none='structured description',
            kpis=[{'id': 'k1', 'title': 'Reduce deploy time', 'description': ''}],
            initiatives=[{'id': 'i1', 'title': 'Zero-touch', 'description': ''}],
        )

    assert result['kpiScores']['k1'] == 80
    assert 'i1' in result['matchedInitiativeIds']
    call_body = json.loads(mock_bedrock.invoke_model.call_args[1]['body'])
    assert 'structured description' in call_body['messages'][0]['content']


def test_score_idea_alignment_falls_back_to_pain_point():
    """Falls back to raw_pain_point when description_or_none is empty."""
    mock_bedrock = MagicMock()
    mock_bedrock.invoke_model.return_value = _make_bedrock_response(
        {'kpiScores': {}, 'matchedInitiativeIds': []}
    )

    with patch('tools.bedrock', mock_bedrock):
        from tools import score_idea_alignment
        score_idea_alignment(
            idea_id='idea-1',
            raw_pain_point='the pain point',
            description_or_none='',
            kpis=[],
            initiatives=[],
        )

    call_body = json.loads(mock_bedrock.invoke_model.call_args[1]['body'])
    assert 'the pain point' in call_body['messages'][0]['content']


def test_score_idea_alignment_strips_markdown_fences():
    """Strips ```json ... ``` fences from Bedrock response."""
    raw_json = json.dumps({'kpiScores': {'k1': 50}, 'matchedInitiativeIds': []})
    mock_resp = MagicMock()
    mock_resp['body'].read.return_value = json.dumps({
        'content': [{'text': f'```json\n{raw_json}\n```'}]
    }).encode()

    mock_bedrock = MagicMock()
    mock_bedrock.invoke_model.return_value = mock_resp

    with patch('tools.bedrock', mock_bedrock):
        from tools import score_idea_alignment
        result = score_idea_alignment('idea-1', 'pain', '', [], [])

    assert result['kpiScores']['k1'] == 50


def test_score_idea_alignment_strips_plain_fences():
    """Strips ``` (no language tag) fences from Bedrock response."""
    raw_json = json.dumps({'kpiScores': {}, 'matchedInitiativeIds': []})
    mock_resp = MagicMock()
    mock_resp['body'].read.return_value = json.dumps({
        'content': [{'text': f'```\n{raw_json}\n```'}]
    }).encode()

    mock_bedrock = MagicMock()
    mock_bedrock.invoke_model.return_value = mock_resp

    with patch('tools.bedrock', mock_bedrock):
        from tools import score_idea_alignment
        result = score_idea_alignment('idea-1', 'pain', '', [], [])

    assert 'kpiScores' in result


# ── update_idea_scores ────────────────────────────────────────────────────────

def test_update_idea_scores_calls_update_item_for_each():
    """Calls UpdateItem once per idea in the batch."""
    mock_table = MagicMock()

    updates = [
        {'ideaId': 'a', 'priorityScore': 80, 'kpiAlignment': {}, 'initiativeAlignment': [], 'alignmentTags': []},
        {'ideaId': 'b', 'priorityScore': 60},
    ]

    with patch('tools.get_table', return_value=mock_table):
        from tools import update_idea_scores
        result = update_idea_scores(updates)

    assert mock_table.update_item.call_count == 2
    assert 'Updated scores for 2 ideas' in result


def test_update_idea_scores_empty_list():
    """Empty updates list returns immediately without DynamoDB calls."""
    mock_table = MagicMock()

    with patch('tools.get_table', return_value=mock_table):
        from tools import update_idea_scores
        result = update_idea_scores([])

    mock_table.update_item.assert_not_called()
    assert '0 ideas' in result


def test_update_idea_scores_uses_defaults_for_missing_fields():
    """Missing optional fields default to empty dict/list."""
    mock_table = MagicMock()

    with patch('tools.get_table', return_value=mock_table):
        from tools import update_idea_scores
        update_idea_scores([{'ideaId': 'x', 'priorityScore': 75}])

    call_kwargs = mock_table.update_item.call_args[1]
    assert call_kwargs['ExpressionAttributeValues'][':ka'] == {}
    assert call_kwargs['ExpressionAttributeValues'][':ia'] == []
    assert call_kwargs['ExpressionAttributeValues'][':tags'] == []


# ── submit_ranking_results ────────────────────────────────────────────────────

def test_submit_ranking_results_saves_audit_record():
    """Saves a ScoringHistory item with correct fields."""
    mock_table = MagicMock()

    ranked = [{'ideaId': f'idea-{i}', 'priorityScore': 100 - i} for i in range(15)]

    with patch('tools.get_table', return_value=mock_table):
        from tools import submit_ranking_results
        result = submit_ranking_results(
            run_id='run-1',
            context_id='ctx-1',
            context_version=3,
            ranked_ideas=ranked,
            triggered_by='context_change',
            duration_ms=5000,
        )

    mock_table.put_item.assert_called_once()
    item = mock_table.put_item.call_args[1]['Item']
    assert item['runId'] == 'run-1'
    assert item['ideasScored'] == 15
    assert len(item['topIdeas']) == 10  # capped at 10
    assert item['triggeredBy'] == 'context_change'
    assert 'expiresAt' in item
    assert '15 ideas scored' in result


def test_submit_ranking_results_generates_run_id_when_empty():
    """Generates a UUID run_id when empty string is passed."""
    mock_table = MagicMock()

    with patch('tools.get_table', return_value=mock_table):
        from tools import submit_ranking_results
        submit_ranking_results('', 'ctx-1', 1, [], 'manual', 1000)

    item = mock_table.put_item.call_args[1]['Item']
    assert item['runId'] != ''
    assert len(item['runId']) == 36  # UUID format


# ── score_idea_alignment — JSON parse fallback ────────────────────────────────

def test_score_idea_alignment_returns_fallback_on_invalid_json():
    """Returns empty fallback scores when Bedrock returns non-JSON text."""
    mock_resp = MagicMock()
    mock_resp['body'].read.return_value = json.dumps({
        'content': [{'text': 'Sorry, I cannot score this idea.'}]
    }).encode()

    mock_bedrock = MagicMock()
    mock_bedrock.invoke_model.return_value = mock_resp

    with patch('tools.bedrock', mock_bedrock):
        from tools import score_idea_alignment
        result = score_idea_alignment('idea-1', 'pain', '', [], [])

    assert result == {'kpiScores': {}, 'matchedInitiativeIds': []}


def test_score_idea_alignment_handles_malformed_fences():
    """Handles response with no closing fence gracefully (no IndexError)."""
    raw_json = json.dumps({'kpiScores': {'k1': 70}, 'matchedInitiativeIds': []})
    mock_resp = MagicMock()
    # No closing ``` — old split('```')[1] would IndexError; regex handles it
    mock_resp['body'].read.return_value = json.dumps({
        'content': [{'text': f'```json\n{raw_json}'}]
    }).encode()

    mock_bedrock = MagicMock()
    mock_bedrock.invoke_model.return_value = mock_resp

    with patch('tools.bedrock', mock_bedrock):
        from tools import score_idea_alignment
        result = score_idea_alignment('idea-1', 'pain', '', [], [])

    assert result['kpiScores']['k1'] == 70


# ── update_idea_scores — priority score clamping ──────────────────────────────

def test_update_idea_scores_clamps_score_above_100():
    """Priority scores above 100 are clamped to 100."""
    mock_table = MagicMock()

    with patch('tools.get_table', return_value=mock_table):
        from tools import update_idea_scores
        update_idea_scores([{'ideaId': 'x', 'priorityScore': 150}])

    call_kwargs = mock_table.update_item.call_args[1]
    assert call_kwargs['ExpressionAttributeValues'][':ps'] == 100


def test_update_idea_scores_clamps_score_below_0():
    """Priority scores below 0 are clamped to 0."""
    mock_table = MagicMock()

    with patch('tools.get_table', return_value=mock_table):
        from tools import update_idea_scores
        update_idea_scores([{'ideaId': 'x', 'priorityScore': -10}])

    call_kwargs = mock_table.update_item.call_args[1]
    assert call_kwargs['ExpressionAttributeValues'][':ps'] == 0


def test_update_idea_scores_partial_failure_continues():
    """A single UpdateItem failure does not prevent other updates from running."""
    mock_table = MagicMock()
    call_count = 0

    def _side_effect(**kwargs):
        nonlocal call_count
        call_count += 1
        if kwargs['Key']['ideaId'] == 'bad':
            raise Exception('DynamoDB error')

    mock_table.update_item.side_effect = _side_effect

    updates = [
        {'ideaId': 'good1', 'priorityScore': 80},
        {'ideaId': 'bad', 'priorityScore': 60},
        {'ideaId': 'good2', 'priorityScore': 40},
    ]

    with patch('tools.get_table', return_value=mock_table):
        from tools import update_idea_scores
        result = update_idea_scores(updates)  # should not raise

    assert call_count == 3  # all 3 attempted
    assert 'Updated scores for 3 ideas' in result
