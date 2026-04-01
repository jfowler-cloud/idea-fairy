"""SES notifications triggered by DynamoDB Streams on the Ideas table.

Compares NewImage vs OldImage to detect status changes and notifies the submitter.
"""
import html
import os
import boto3
from aws_lambda_powertools import Logger, Tracer
from boto3.dynamodb.types import TypeDeserializer

logger = Logger(service="notify")
tracer = Tracer(service="notify")

ses = boto3.client('ses')
_deserializer = TypeDeserializer()


def _deserialize(item: dict) -> dict:
    return {k: _deserializer.deserialize(v) for k, v in item.items()}


STATUS_MESSAGES = {
    'submitted': ('Your idea has been received', 'Your idea has been reviewed and is now in our queue.'),
    'under_review': ('Your idea is under review', 'Our team is actively reviewing your idea.'),
    'planned': ('Your idea has been planned', 'Great news — your idea has been added to our roadmap.'),
    'in_progress': ('Work has started on your idea', 'A team member has started working on your idea.'),
    'done': ('Your idea has been completed', 'Your idea has been built and shipped.'),
    'rejected': ('Update on your idea', 'After review, we\'ve decided not to move forward with this idea at this time.'),
    'archived': ('Your idea has been archived', 'Your idea has been archived.'),
}


@tracer.capture_lambda_handler
def handler(event: dict, context) -> None:
    from_email = os.environ.get('SES_FROM_EMAIL', 'noreply@ideafairy.dev')

    for record in event.get('Records', []):
        if record.get('eventName') not in ('MODIFY', 'INSERT'):
            continue

        new_image = _deserialize(record['dynamodb'].get('NewImage', {}))
        old_image = _deserialize(record['dynamodb'].get('OldImage', {}))

        new_status = new_image.get('status')
        old_status = old_image.get('status')

        if new_status == old_status:
            continue

        submitter_email = new_image.get('submitterEmail')
        if not submitter_email:
            continue

        subject, body_text = STATUS_MESSAGES.get(new_status, ('Update on your idea', f'Your idea status changed to {new_status}.'))
        title = html.escape(new_image.get('title') or new_image.get('rawPainPoint', 'your idea')[:80])
        admin_notes = new_image.get('adminNotes', '')
        notes_html = f'<p><strong>Note from admin:</strong> {html.escape(admin_notes)}</p>' if admin_notes else ''

        try:
            ses.send_email(
                Source=from_email,
                Destination={'ToAddresses': [submitter_email]},
                Message={
                    'Subject': {'Data': f'{subject} — Idea Fairy', 'Charset': 'UTF-8'},
                    'Body': {'Html': {'Data': f"""<html><body>
<h2>{subject}</h2>
<p><em>{title}</em></p>
<p>{html.escape(body_text)}</p>
{notes_html}
<p><small>— Idea Fairy</small></p>
</body></html>""", 'Charset': 'UTF-8'}},
                },
            )
            logger.info("Notified %s: idea status %s → %s", submitter_email, old_status, new_status)
        except Exception as e:
            logger.error("Failed to send notification to %s: %s", submitter_email, e)
            raise
