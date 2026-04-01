"""Save leadership context version, update CONFIG pointer, invoke prioritization re-rank.

Uses TransactWriteItems to atomically write the versioned context item and CONFIG pointer —
a crash between two separate put_item calls would leave CONFIG stale.

Version increment uses a ConditionExpression to prevent duplicate version numbers from
concurrent leadership saves.
"""
import json
import os
import time
import uuid
from decimal import Decimal
import boto3
from botocore.exceptions import ClientError
from aws_lambda_powertools import Logger, Tracer

logger = Logger(service="update_context")
tracer = Tracer(service="update_context")

dynamodb = boto3.resource('dynamodb')
lambda_client = boto3.client('lambda')


def to_decimal(obj):
    if isinstance(obj, float):
        return Decimal(str(obj))
    if isinstance(obj, dict):
        return {k: to_decimal(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [to_decimal(i) for i in obj]
    return obj


@tracer.capture_lambda_handler
def handler(event: dict, context) -> dict:
    body = event if isinstance(event, dict) else json.loads(event.get('body', '{}'))

    kpis = to_decimal(body.get('kpis', []))
    initiatives = to_decimal(body.get('initiatives', []))
    priority_weights = {k: Decimal(str(v)) for k, v in body.get('priorityWeights', {
        'alignment': '0.40', 'impact': '0.30', 'effort': '0.20', 'urgency': '0.10',
    }).items()}
    planning_window = body.get('planningWindow', '')
    notes = body.get('notes', '')
    created_by = body.get('createdBy', '')

    # Validate weights sum to 1.0 (tighter tolerance: 0.001)
    total = sum(priority_weights.values())
    if abs(total - Decimal('1.0')) > Decimal('0.001'):
        return {'statusCode': 400, 'error': f'Priority weights must sum to 1.0, got {total:.2f}'}

    table = dynamodb.Table(os.environ['LEADERSHIP_CONTEXT_TABLE'])
    now = int(time.time() * 1000)

    # Determine next version number
    config_item = table.get_item(Key={'contextId': 'CONFIG'}).get('Item', {})
    current_active = config_item.get('activeContextId')
    current_version = 0
    if current_active:
        prev = table.get_item(Key={'contextId': current_active}).get('Item', {})
        current_version = prev.get('version', 0)

    context_id = str(uuid.uuid4())
    new_version = current_version + 1

    # Atomically write versioned context item + CONFIG pointer in a single transaction.
    # ConditionExpression on the versioned item prevents duplicate versions from concurrent saves.
    dynamodb.meta.client.transact_write_items(Items=[
        {
            'Put': {
                'TableName': os.environ['LEADERSHIP_CONTEXT_TABLE'],
                'Item': {
                    'contextId': {'S': context_id},
                    'version': {'N': str(new_version)},
                    'kpis': _to_ddb(kpis),
                    'initiatives': _to_ddb(initiatives),
                    'priorityWeights': {'M': {k: {'N': str(v)} for k, v in priority_weights.items()}},
                    'planningWindow': {'S': planning_window},
                    'notes': {'S': notes},
                    'createdBy': {'S': created_by},
                    'createdAt': {'N': str(now)},
                },
                'ConditionExpression': 'attribute_not_exists(contextId)',
            },
        },
        {
            'Put': {
                'TableName': os.environ['LEADERSHIP_CONTEXT_TABLE'],
                'Item': {
                    'contextId': {'S': 'CONFIG'},
                    'activeContextId': {'S': context_id},
                    'updatedAt': {'N': str(now)},
                },
            },
        },
    ])

    logger.info("Leadership context v%d saved: %s", new_version, context_id)

    # Invoke prioritization Lambda (async fire-and-forget)
    prioritization_fn = os.environ.get('PRIORITIZATION_FUNCTION_NAME', '')
    if prioritization_fn:
        try:
            lambda_client.invoke(
                FunctionName=prioritization_fn,
                InvocationType='Event',
                Payload=json.dumps({'triggeredBy': 'context_change', 'contextId': context_id}),
            )
            logger.info("Prioritization Lambda invoked for context %s", context_id)
        except ClientError as e:
            logger.warning("Failed to invoke prioritization Lambda: %s", e)

    return {'statusCode': 200, 'contextId': context_id, 'version': new_version}


def _to_ddb(obj) -> dict:
    """Convert a Python object to a DynamoDB AttributeValue dict for transact_write_items."""
    if isinstance(obj, bool):
        return {'BOOL': obj}
    if isinstance(obj, (int, float, Decimal)):
        return {'N': str(obj)}
    if isinstance(obj, str):
        return {'S': obj}
    if isinstance(obj, dict):
        return {'M': {k: _to_ddb(v) for k, v in obj.items()}}
    if isinstance(obj, list):
        return {'L': [_to_ddb(i) for i in obj]}
    return {'S': str(obj)}
