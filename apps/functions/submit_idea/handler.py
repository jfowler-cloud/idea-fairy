"""Validate + rate-limit input, create stub Ideas item, start enrichment Step Functions workflow."""
import json
import os
import time
import uuid
import boto3
from aws_lambda_powertools import Logger, Metrics, Tracer
from aws_lambda_powertools.metrics import MetricUnit

logger = Logger(service="submit_idea")
tracer = Tracer(service="submit_idea")
metrics = Metrics(namespace="IdeaFairy", service="submit_idea")

dynamodb = boto3.resource('dynamodb')
sfn = boto3.client('stepfunctions')


def _rate_limit_ok(table, submitter_id: str, cooldown_minutes: int) -> bool:
    """Check that the submitter hasn't submitted within the cooldown window."""
    from boto3.dynamodb.conditions import Key
    cutoff = int(time.time() * 1000) - cooldown_minutes * 60 * 1000
    resp = table.query(
        IndexName='SubmitterIndex',
        KeyConditionExpression=Key('submitterId').eq(submitter_id) & Key('createdAt').gt(cutoff),
        Limit=1,
    )
    return len(resp.get('Items', [])) == 0


@tracer.capture_lambda_handler
@metrics.log_metrics
def handler(event: dict, context) -> dict:
    body = event if isinstance(event, dict) else json.loads(event.get('body', '{}'))

    submitter_id = body.get('submitterId', '')
    submitter_email = body.get('submitterEmail', '')
    submitter_name = body.get('submitterName', '')
    raw_pain_point = (body.get('rawPainPoint') or '').strip()

    max_len = int(os.environ.get('MAX_DESCRIPTION_LENGTH', '2000'))
    cooldown = int(os.environ.get('COOLDOWN_MINUTES', '5'))

    if not submitter_id or not raw_pain_point:
        return {'statusCode': 400, 'error': 'submitterId and rawPainPoint are required'}

    if len(raw_pain_point) > max_len:
        return {'statusCode': 400, 'error': f'rawPainPoint exceeds {max_len} characters'}

    table = dynamodb.Table(os.environ['IDEAS_TABLE'])

    if not _rate_limit_ok(table, submitter_id, cooldown):
        return {'statusCode': 429, 'error': f'Please wait {cooldown} minutes between submissions'}

    idea_id = str(uuid.uuid4())
    now = int(time.time() * 1000)

    # Collect any pre-refined fields from the chat UI
    refined = {k: body[k] for k in (
        'refinedTitle', 'refinedDescription', 'category', 'effort',
        'impactScore', 'urgencyScore', 'affectedTeams', 'estimatedTimeSaved', 'alignmentTags',
    ) if body.get(k) is not None}

    # Write stub item — enrichment agent fills in / improves the rest
    table.put_item(Item={
        'ideaId': idea_id,
        'submitterId': submitter_id,
        'submitterEmail': submitter_email,
        'submitterName': submitter_name,
        'rawPainPoint': raw_pain_point,
        'status': 'pending',
        'createdAt': now,
        'updatedAt': now,
        **refined,
    })

    # Start enrichment workflow
    sfn.start_execution(
        stateMachineArn=os.environ['ENRICHMENT_WORKFLOW_ARN'],
        name=f"enrich-{idea_id}",
        input=json.dumps({'ideaId': idea_id, 'rawPainPoint': raw_pain_point}),
    )

    metrics.add_metric(name='IdeaSubmitted', unit=MetricUnit.Count, value=1)
    logger.info("Idea %s submitted by %s", idea_id, submitter_id)

    return {'statusCode': 200, 'ideaId': idea_id}
