"""Tests for Idea Enrichment Lambda handler."""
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


def test_handler_missing_idea_id():
    """Missing ideaId returns 400."""
    with patch('handler.make_agent'):
        from handler import handler
        result = handler({'rawPainPoint': 'something'}, None)
    assert result['statusCode'] == 400
    assert 'Missing' in result['error']


def test_handler_missing_pain_point():
    """Missing rawPainPoint returns 400."""
    with patch('handler.make_agent'):
        from handler import handler
        result = handler({'ideaId': 'idea-1'}, None)
    assert result['statusCode'] == 400


def test_handler_both_missing():
    """Empty event returns 400."""
    with patch('handler.make_agent'):
        from handler import handler
        result = handler({}, None)
    assert result['statusCode'] == 400


def test_handler_success():
    """Valid event invokes agent and returns 200."""
    mock_agent = MagicMock(return_value='Enrichment complete')

    with patch('handler.make_agent', return_value=mock_agent):
        from handler import handler
        result = handler({'ideaId': 'idea-1', 'rawPainPoint': 'Deploy is slow'}, None)

    assert result['statusCode'] == 200
    assert result['ideaId'] == 'idea-1'
    assert 'body' in result
    mock_agent.assert_called_once()


def test_handler_passes_tools_to_agent():
    """Handler passes get_leadership_context and save_enriched_idea to make_agent."""
    mock_agent = MagicMock(return_value='done')
    captured_tools = []

    def capture_make_agent(tools):
        captured_tools.extend(tools)
        return mock_agent

    with patch('handler.make_agent', side_effect=capture_make_agent):
        from handler import handler
        handler({'ideaId': 'idea-1', 'rawPainPoint': 'pain'}, None)

    assert len(captured_tools) == 2


def test_make_agent_constructs_agent():
    """make_agent calls BedrockModel and Agent with correct args."""
    from unittest.mock import MagicMock
    mock_bedrock = MagicMock()
    mock_agent_cls = MagicMock()
    mock_strands = MagicMock()
    mock_strands.Agent = mock_agent_cls
    mock_strands.tool = lambda fn: fn
    mock_strands_models = MagicMock()
    mock_strands_models.bedrock = MagicMock()
    mock_strands_models.bedrock.BedrockModel = mock_bedrock

    with patch.dict('sys.modules', {
        'strands': mock_strands,
        'strands.models': mock_strands_models,
        'strands.models.bedrock': mock_strands_models.bedrock,
    }):
        from agent import make_agent
        tools = [MagicMock()]
        make_agent(tools)

    mock_bedrock.assert_called_once()
    mock_agent_cls.assert_called_once()
