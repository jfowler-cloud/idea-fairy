"""DynamoDB helpers shared across agents and functions."""
import boto3
from boto3.dynamodb.conditions import Key
from typing import Optional
from config import app_config

dynamodb = boto3.resource('dynamodb', region_name=app_config.aws_region)


def get_table(name: str):
    return dynamodb.Table(name)


def get_active_context() -> Optional[dict]:
    """Fetch the active LeadershipContext via the CONFIG pointer item."""
    table = get_table(app_config.leadership_context_table)
    config_item = table.get_item(Key={'contextId': 'CONFIG'}).get('Item')
    if not config_item:
        return None
    active_id = config_item.get('activeContextId')
    if not active_id:
        return None
    return table.get_item(Key={'contextId': active_id}).get('Item')


def get_ideas_by_status(status: str) -> list[dict]:
    """Query Ideas by status using StatusIndex."""
    table = get_table(app_config.ideas_table)
    resp = table.query(
        IndexName='StatusIndex',
        KeyConditionExpression=Key('status').eq(status),
    )
    return resp.get('Items', [])
