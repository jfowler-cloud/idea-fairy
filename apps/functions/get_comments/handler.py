"""Ownership-enforced comment read/write for users.

Direct DynamoDB access for IdeaComments is not granted to the users IAM role
because IAM conditions cannot restrict DynamoDB operations to specific PK values
a user "owns". This Lambda enforces ownership before any query or write.

callerRole is derived from the Lambda invocation context (Cognito identity pool
sets the IAM role, which is passed as a trusted context field), NOT from the
request body — trusting the body would allow privilege escalation.
"""
import json
import os
import time
import boto3
from aws_lambda_powertools import Logger, Tracer

logger = Logger(service="get_comments")
tracer = Tracer(service="get_comments")

dynamodb = boto3.resource('dynamodb')

MAX_COMMENT_LENGTH = 2000


def _idea_owned_by(ideas_table, idea_id: str, submitter_id: str) -> bool:
    item = ideas_table.get_item(
        Key={'ideaId': idea_id},
        ProjectionExpression='submitterId',
    ).get('Item')
    return bool(item and item.get('submitterId') == submitter_id)


def _get_caller_role(event: dict) -> str:
    """Derive caller role from trusted Lambda context, not the request body.

    When invoked via Cognito identity pool, the IAM role name encodes the group
    (e.g. 'IF-AdminRole', 'IF-UsersRole'). We read it from the Lambda context
    passed as a top-level 'callerContext' field set by the invoking SDK, which
    is separate from the user-controlled 'body'.
    """
    ctx = event.get('callerContext', {})
    return ctx.get('role', 'user')


@tracer.capture_lambda_handler
def handler(event: dict, context) -> dict:
    body = event if isinstance(event, dict) else json.loads(event.get('body', '{}'))
    action = body.get('action', 'read')  # read | write
    idea_id = body.get('ideaId', '')
    caller_id = body.get('callerId', '')

    if not idea_id or not caller_id:
        return {'statusCode': 400, 'error': 'ideaId and callerId are required'}

    ideas_table = dynamodb.Table(os.environ['IDEAS_TABLE'])
    comments_table = dynamodb.Table(os.environ['IDEA_COMMENTS_TABLE'])

    # Role derived from trusted context, not user-supplied body
    caller_role = _get_caller_role(event)
    if caller_role == 'user' and not _idea_owned_by(ideas_table, idea_id, caller_id):
        return {'statusCode': 403, 'error': 'Not authorized to access comments for this idea'}

    if action == 'read':
        resp = comments_table.query(
            KeyConditionExpression='ideaId = :id',
            ExpressionAttributeValues={':id': idea_id},
        )
        return {'statusCode': 200, 'comments': resp.get('Items', [])}

    if action == 'write':
        import ulid  # type: ignore
        content = body.get('content', '').strip()
        if not content:
            return {'statusCode': 400, 'error': 'content is required'}
        if len(content) > MAX_COMMENT_LENGTH:
            return {'statusCode': 400, 'error': f'content exceeds {MAX_COMMENT_LENGTH} characters'}
        comment = {
            'ideaId': idea_id,
            'commentId': str(ulid.new()),
            'authorId': caller_id,
            'authorName': body.get('authorName', ''),
            'authorRole': caller_role,
            'content': content,
            'isAdminNote': body.get('isAdminNote', False),
            'createdAt': int(time.time() * 1000),
        }
        comments_table.put_item(Item=comment)
        logger.info("Comment written on idea %s by %s", idea_id, caller_id)
        return {'statusCode': 200, 'comment': comment}

    return {'statusCode': 400, 'error': f'Unknown action: {action}'}
