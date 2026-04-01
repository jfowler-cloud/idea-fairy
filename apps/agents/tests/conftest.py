"""Shared pytest fixtures for agent tests."""
import os
import sys
from unittest.mock import MagicMock, patch

# Disable Powertools tracing/metrics in tests
os.environ['POWERTOOLS_TRACE_DISABLED'] = 'true'
os.environ['POWERTOOLS_METRICS_DISABLED'] = 'true'
os.environ['POWERTOOLS_SERVICE_NAME'] = 'test'

# Stub aws_xray_sdk so Tracer() doesn't fail when the package isn't installed
if 'aws_xray_sdk' not in sys.modules:
    _xray_stub = MagicMock()
    sys.modules['aws_xray_sdk'] = _xray_stub
    sys.modules['aws_xray_sdk.core'] = _xray_stub
    sys.modules['aws_xray_sdk.core.xray_recorder'] = _xray_stub

# Stub aws_lambda_powertools
_pt = MagicMock()
_pt.Logger.return_value = MagicMock()
_pt.Tracer.return_value = MagicMock()
_pt.Tracer.return_value.capture_lambda_handler = lambda fn: fn
sys.modules['aws_lambda_powertools'] = _pt
sys.modules['aws_lambda_powertools.logging'] = _pt
sys.modules['aws_lambda_powertools.tracing'] = _pt

# Stub strands and strands.models.bedrock so agent.py can be imported
_strands = MagicMock()
_strands.Agent = MagicMock(return_value=MagicMock())
# @tool decorator must be a no-op passthrough so the actual function body runs in tests
_strands.tool = lambda fn: fn
sys.modules['strands'] = _strands
sys.modules['strands.models'] = MagicMock()
sys.modules['strands.models.bedrock'] = MagicMock()

# Add shared layer to path
_base = os.path.dirname(__file__)
_shared = os.path.abspath(os.path.join(_base, '..', 'shared'))
sys.path.insert(0, _shared)

# Table env vars
os.environ.setdefault('IDEAS_TABLE', 'IF-Ideas')
os.environ.setdefault('LEADERSHIP_CONTEXT_TABLE', 'IF-LeadershipContext')
os.environ.setdefault('IDEA_COMMENTS_TABLE', 'IF-IdeaComments')
os.environ.setdefault('SCORING_HISTORY_TABLE', 'IF-ScoringHistory')
os.environ.setdefault('DEPLOYMENT_TIER', 'testing')
os.environ.setdefault('AWS_REGION', 'us-east-1')
os.environ.setdefault('ENRICHMENT_MODEL', 'us.anthropic.claude-haiku-4-5-20251001-v1:0')
os.environ.setdefault('PRIORITIZATION_MODEL', 'us.anthropic.claude-haiku-4-5-20251001-v1:0')

import pytest  # noqa: E402

_mock_boto3_client = MagicMock()
_mock_boto3_resource = MagicMock()
patch('boto3.client', return_value=_mock_boto3_client).start()
patch('boto3.resource', return_value=_mock_boto3_resource).start()

_base = os.path.dirname(__file__)
_AGENT_DIRS = [
    os.path.abspath(os.path.join(_base, '..', d))
    for d in ('idea_enrichment', 'prioritization')
]
_HANDLER_MODULES = ('handler', 'tools', 'agent', 'config', 'db')

@pytest.fixture(autouse=True)
def _isolate_handler_module():
    """Evict handler/tools/agent from sys.modules before every test."""
    for mod in _HANDLER_MODULES:
        sys.modules.pop(mod, None)
    for d in _AGENT_DIRS:
        while d in sys.path:
            sys.path.remove(d)
    yield
    for mod in _HANDLER_MODULES:
        sys.modules.pop(mod, None)
