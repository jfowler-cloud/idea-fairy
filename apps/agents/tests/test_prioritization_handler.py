"""Tests for Prioritization agent handler."""
import sys
import os
import pytest
from unittest.mock import MagicMock, patch

_HANDLER_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'prioritization'))

@pytest.fixture(autouse=True)
def _set_path():
    sys.path.insert(0, _HANDLER_DIR)
    yield
    if _HANDLER_DIR in sys.path:
        sys.path.remove(_HANDLER_DIR)


def test_handler_default_triggered_by():
    """Handler defaults triggeredBy to 'manual' when not in event."""
    mock_agent = MagicMock(return_value='done')

    with patch('handler.make_agent', return_value=mock_agent):
        from handler import handler
        result = handler({}, None)

    assert result['statusCode'] == 200
    assert 'runId' in result
    assert 'durationMs' in result
    prompt_arg = mock_agent.call_args[0][0]
    assert 'manual' in prompt_arg


def test_handler_custom_triggered_by():
    """Handler passes triggeredBy from event to agent prompt."""
    mock_agent = MagicMock(return_value='done')

    with patch('handler.make_agent', return_value=mock_agent):
        from handler import handler
        handler({'triggeredBy': 'context_change'}, None)

    prompt_arg = mock_agent.call_args[0][0]
    assert 'context_change' in prompt_arg


def test_handler_passes_all_tools():
    """Handler passes all 5 tools to make_agent."""
    mock_agent = MagicMock(return_value='done')
    captured_tools = []

    def capture(tools):
        captured_tools.extend(tools)
        return mock_agent

    with patch('handler.make_agent', side_effect=capture):
        from handler import handler
        handler({}, None)

    assert len(captured_tools) == 5


def test_handler_returns_body_as_string():
    """Handler converts agent response to string in body field."""
    mock_agent = MagicMock(return_value=42)  # non-string response

    with patch('handler.make_agent', return_value=mock_agent):
        from handler import handler
        result = handler({}, None)

    assert result['body'] == '42'


def test_handler_run_id_is_uuid():
    """Each handler invocation generates a unique UUID run_id."""
    mock_agent = MagicMock(return_value='done')

    with patch('handler.make_agent', return_value=mock_agent):
        from handler import handler
        r1 = handler({}, None)
        r2 = handler({}, None)

    assert r1['runId'] != r2['runId']
    assert len(r1['runId']) == 36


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
