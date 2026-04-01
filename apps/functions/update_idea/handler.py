"""Admin status / notes / timeline / priority override updates."""
import json
import os
import time
import boto3
from aws_lambda_powertools import Logger, Tracer

logger = Logger(service="update_idea")
tracer = Tracer(service="update_idea")

dynamodb = boto3.resource('dynamodb')

VALID_STATUSES = {'submitted', 'under_review', 'planned', 'in_progress', 'done', 'rejected', 'archived'}


@tracer.capture_lambda_handler
def handler(event: dict, context) -> dict:
    body = event if isinstance(event, dict) else json.loads(event.get('body', '{}'))
    idea_id = body.get('ideaId', '')

    if not idea_id:
        return {'statusCode': 400, 'error': 'ideaId is required'}

    table = dynamodb.Table(os.environ['IDEAS_TABLE'])
    now = int(time.time() * 1000)

    updates: dict = {'updatedAt': now}
    expr_names: dict = {}
    expr_values: dict = {':now': now}
    set_parts = ['updatedAt=:now']

    if 'status' in body:
        if body['status'] not in VALID_STATUSES:
            return {'statusCode': 400, 'error': f"Invalid status: {body['status']}"}
        set_parts.append('#st=:status')
        expr_names['#st'] = 'status'
        expr_values[':status'] = body['status']

    if 'adminNotes' in body:
        notes = str(body['adminNotes'])
        if len(notes) > 2000:
            return {'statusCode': 400, 'error': 'adminNotes exceeds 2000 characters'}
        set_parts.append('adminNotes=:notes')
        expr_values[':notes'] = notes

    if 'estimatedTimeline' in body:
        timeline = str(body['estimatedTimeline'])
        if len(timeline) > 500:
            return {'statusCode': 400, 'error': 'estimatedTimeline exceeds 500 characters'}
        set_parts.append('estimatedTimeline=:timeline')
        expr_values[':timeline'] = timeline

    if 'priorityOverride' in body:
        set_parts.append('priorityOverride=:override')
        expr_values[':override'] = max(0, min(100, int(body['priorityOverride'])))

    if 'rejectionReason' in body:
        reason = str(body['rejectionReason'])
        if len(reason) > 500:
            return {'statusCode': 400, 'error': 'rejectionReason exceeds 500 characters'}
        set_parts.append('rejectionReason=:reason')
        expr_values[':reason'] = reason

    if 'duplicateOf' in body:
        set_parts.append('duplicateOf=:dup')
        expr_values[':dup'] = body['duplicateOf']

    kwargs: dict = {
        'Key': {'ideaId': idea_id},
        'UpdateExpression': 'SET ' + ', '.join(set_parts),
        'ExpressionAttributeValues': expr_values,
        'ReturnValues': 'ALL_NEW',
    }
    if expr_names:
        kwargs['ExpressionAttributeNames'] = expr_names

    result = table.update_item(**kwargs)
    logger.info("Idea %s updated: %s", idea_id, list(updates.keys()))
    return {'statusCode': 200, 'idea': result.get('Attributes', {})}
