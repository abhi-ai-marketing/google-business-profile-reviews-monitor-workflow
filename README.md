# Google Business Profile Reviews Monitor Workflow

AI-assisted workflow to monitor reviews across multiple Google Business Profile locations using Google Business Profile API, Apps Script, Google Sheets and email alerts.

## Objective

The objective of this project is to turn manual multi-location review checking into a repeatable workflow.

The workflow:

- Fetches business locations from Google Business Profile API.
- Fetches latest Google reviews per location.
- Compares each review against a processed Review ID list.
- Sends internal email alerts only for new reviews.
- Stores processed Review IDs in Google Sheets.
- Adds an AI support layer for sentiment, urgency, issue themes, summary and draft response direction.
- Keeps humans in control before public replies.

## Tools used

- Google Business Profile API
- Google Apps Script
- Google Sheets
- Gmail / MailApp alerts
- OpenAI or Gemini API as the AI support layer
- GitHub Pages for public documentation

## Google API access requirement

Before a live version can fetch reviews, the Google Cloud project must be approved for Google Business Profile API access.

Typical setup path:

1. Create or select a Google Cloud project.
2. Request Google Business Profile API access.
3. Wait for Google approval.
4. Enable the required APIs.
5. Link Apps Script to the correct Google Cloud project.
6. Add required OAuth scopes.
7. Test account, location and review API calls.

Planning note: allow several working days for the access review before live review fetching can be tested.

## Google Sheet tabs

| Tab | Purpose |
|---|---|
| `Settings` | Stores configuration such as alert emails, review limit, test mode and AI settings. |
| `Processed_Reviews` | Stores Review IDs already processed by the workflow. |
| `Email Debug` | Stores debug notes and email send logs. |
| `Locations` | Future-ready tab for branch/location-level routing. |

## Example Settings tab

```text
Key                       Value
ALERT_EMAIL               review-alerts@example.com
COMMON_ALERT_EMAILS       marketing@example.com, manager@example.com
MAX_REVIEWS_PER_LOCATION  10
TEST_MODE                 NO
AI_ENABLED                YES
AI_PROVIDER               OPENAI or GEMINI
```

## Workflow

1. Apps Script runs on an hourly trigger.
2. Script fetches all Google Business Profile locations.
3. Script fetches latest reviews for each location.
4. Each Review ID is checked against `Processed_Reviews`.
5. Old Review IDs are skipped.
6. New reviews trigger email alerts.
7. AI can analyse the review and suggest summary, urgency and draft reply direction.
8. The Review ID is stored so it will not trigger again.

## Code

The full Apps Script code is in:

```text
src/Code.gs
```

## Key function

```javascript
function monitorNewGBPReviews() {
  const settings = getSettings_();
  const alertRecipients = getAlertRecipients_(settings);
  const reviewLimit = getReviewLimit_(settings);
  const aiEnabled = isAiEnabled_(settings);

  const locations = fetchGBPLocations_(GBP_MAIN_ACCOUNT);
  const processedIds = getProcessedReviewIds_();

  locations.forEach(function(location) {
    const reviews = fetchGBPReviews_(GBP_MAIN_ACCOUNT, location.name, reviewLimit);

    reviews.forEach(function(review) {
      const reviewId = review.reviewId || '';
      if (!reviewId) return;
      if (processedIds.has(reviewId)) return;

      const reviewData = buildReviewData_(location, review);
      if (aiEnabled) reviewData.ai = analyseReviewWithAI_(settings, reviewData);

      sendReviewAlertEmail_(alertRecipients, reviewData);
      appendProcessedReview_(reviewData);
      processedIds.add(reviewId);
    });
  });
}
```

## GDPR-aware design notes

The workflow is designed with these guardrails:

- Store only what the workflow needs.
- Restrict access to approved team members.
- Use AI only for defined review tasks.
- Use a paid/business AI API with clear data controls rather than free public AI tools for real review data.
- Keep human review before public replies.
- Do not commit API keys or internal data to GitHub.

## Future improvements

- Location-wise routing.
- Rating-based escalation.
- HTML email templates.
- Review ticketing tab.
- Weekly summary report.
- Dashboard for review trends and themes.
- Integration with Slack, Teams or CRM.
