"""Shared pytest fixtures for function tests."""
import os
import sys
from unittest.mock import MagicMock, patch

os.environ['POWERTOOLS_TRACE_DISABLED'] = 'true'
os.environ['POWERTOOLS_METRICS_DISABLED'] = 'true'
os.environ['POWERTOOLS_SERVICE_NAME'] = 'test'

# Stub aws_xray_sdk before any handler imports it
if 'aws_xray_sdk' not in sys.modules:
    _xray_stub = MagicMock()
    sys.modules['aws_xray_sdk'] = _xray_stub
    sys.modules['aws_xray_sdk.core'] = _xray_stub
    sys.modules['aws_xray_sdk.core.xray_recorder'] = _xray_stub

# Stub aws_lambda_powertools so handlers can be imported without the package installed
_pt = MagicMock()
_pt.Logger.return_value = MagicMock()
_pt.Tracer.return_value = MagicMock()
# capture_lambda_handler and log_metrics decorators must be no-op passthroughs
_pt.Tracer.return_value.capture_lambda_handler = lambda fn: fn
_pt.Metrics.return_value = MagicMock()
_pt.Metrics.return_value.log_metrics = lambda fn: fn
_pt.metrics = MagicMock()
_pt.metrics.MetricUnit = MagicMock()
sys.modules['aws_lambda_powertools'] = _pt
sys.modules['aws_lambda_powertools.logging'] = _pt
sys.modules['aws_lambda_powertools.tracing'] = _pt
sys.modules['aws_lambda_powertools.utilities'] = _pt
sys.modules['aws_lambda_powertools.utilities.typing'] = _pt
sys.modules['aws_lambda_powertools.metrics'] = _pt.metrics

# Add shared layer to path
_base = os.path.dirname(__file__)
_shared = os.path.abspath(os.path.join(_base, '..', '..', 'agents', 'shared'))
sys.path.insert(0, _shared)

os.environ.setdefault('IDEAS_TABLE', 'IF-Ideas')
os.environ.setdefault('LEADERSHIP_CONTEXT_TABLE', 'IF-LeadershipContext')
os.environ.setdefault('IDEA_COMMENTS_TABLE', 'IF-IdeaComments')
os.environ.setdefault('SCORING_HISTORY_TABLE', 'IF-ScoringHistory')
os.environ.setdefault('SES_FROM_EMAIL', 'noreply@ideafairy.dev')
os.environ.setdefault('ENRICHMENT_WORKFLOW_ARN', 'arn:aws:states:us-east-1:123456789:stateMachine:IF-EnrichmentWorkflow')
os.environ.setdefault('PRIORITIZATION_AGENT_ID', 'test-agent-id')
os.environ.setdefault('PRIORITIZATION_AGENT_ALIAS_ID', 'test-alias-id')
os.environ.setdefault('MAX_DESCRIPTION_LENGTH', '2000')
os.environ.setdefault('COOLDOWN_MINUTES', '5')
os.environ.setdefault('DEPLOYMENT_TIER', 'testing')
os.environ.setdefault('AWS_REGION', 'us-east-1')

import pytest  # noqa: E402

_mock_boto3_client = MagicMock()
_mock_boto3_resource = MagicMock()
patch('boto3.client', return_value=_mock_boto3_client).start()
patch('boto3.resource', return_value=_mock_boto3_resource).start()

# All function package directories — we'll strip these from sys.path between tests
_base = os.path.dirname(__file__)
_FUNCTION_DIRS = [
    os.path.abspath(os.path.join(_base, '..', d))
    for d in ('submit_idea', 'get_comments', 'update_idea', 'update_context', 'notify')
]
_HANDLER_MODULES = ('handler', 'tools', 'agent', 'config', 'db')

@pytest.fixture(autouse=True)
def _isolate_handler_module():
    """Before each test: evict cached handler modules and remove all function
    dirs from sys.path so the test file's own sys.path.insert wins."""
    for mod in _HANDLER_MODULES:
        sys.modules.pop(mod, None)
    # Strip any previously-inserted function dirs
    for d in _FUNCTION_DIRS:
        while d in sys.path:
            sys.path.remove(d)
    yield
    for mod in _HANDLER_MODULES:
        sys.modules.pop(mod, None)
