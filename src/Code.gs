/*******************************************************
 * AI-Assisted Google Business Profile Reviews Monitor Workflow - Reference Code
 *
 * Purpose:
 * Monitor Google reviews across multiple Business Profile
 * locations, send internal alerts for new reviews only,
 * and optionally add AI classification / response support.
 *
 * IMPORTANT:
 * - Replace placeholder account/location values before use.
 * - Do not commit API keys to GitHub.
 * - For real review data, use a paid/business AI API with clear data controls, not free public AI tools.
 * - Store API keys in Apps Script Properties only.
 * - Review and adapt this code before production use.
 *******************************************************/

const GBP_MAIN_ACCOUNT = 'accounts/YOUR_GBP_ACCOUNT_ID';

const SETTINGS_SHEET_NAME = 'Settings';
const PROCESSED_SHEET_NAME = 'Processed_Reviews';
const DEBUG_SHEET_NAME = 'Email Debug';

/*******************************************************
 * Main scheduled function
 *******************************************************/
function monitorNewGBPReviews() {
  const settings = getSettings_();

  const alertRecipients = getAlertRecipients_(settings);
  const reviewLimit = getReviewLimit_(settings);
  const testMode = isTestMode_(settings);
  const aiEnabled = isAiEnabled_(settings);

  if (!alertRecipients) {
    throw new Error('No alert recipients found. Add COMMON_ALERT_EMAILS or ALERT_EMAIL in Settings.');
  }

  Logger.log('Starting Google Business Profile Reviews Monitor...');
  Logger.log('Review limit per location: ' + reviewLimit);
  Logger.log('Test mode: ' + (testMode ? 'YES' : 'NO'));
  Logger.log('AI enabled: ' + (aiEnabled ? 'YES' : 'NO'));

  const locations = fetchGBPLocations_(GBP_MAIN_ACCOUNT);
  const processedIds = getProcessedReviewIds_();

  let newReviewCount = 0;
  let emailSentCount = 0;

  locations.forEach(function(location) {
    const locationId = getLocationId_(location.name);
    const locationName = location.title || location.name;
    const profileUrl = getLocationProfileUrl_(location);

    Logger.log('Checking reviews for: ' + locationName);

    let reviews = [];

    try {
      reviews = fetchGBPReviews_(GBP_MAIN_ACCOUNT, location.name, reviewLimit);
    } catch (error) {
      logDebug_('MONITOR_ERROR', locationName, error.message);
      Logger.log('Error fetching reviews for ' + locationName + ': ' + error.message);
      return;
    }

    reviews.forEach(function(review) {
      const reviewId = review.reviewId || '';
      if (!reviewId) return;
      if (processedIds.has(reviewId)) return;

      newReviewCount++;

      const reviewData = {
        reviewId: reviewId,
        locationId: locationId,
        locationName: locationName,
        profileUrl: profileUrl,
        starRating: formatStarRating_(review.starRating || ''),
        rawStarRating: review.starRating || '',
        updateTime: review.updateTime || '',
        reviewerName: review.reviewer && review.reviewer.displayName ? review.reviewer.displayName : 'Not shown',
        comment: review.comment || '[No written comment provided]'
      };

      if (aiEnabled) {
        try {
          reviewData.ai = analyseReviewWithAI_(settings, reviewData);
        } catch (error) {
          reviewData.ai = {
            sentiment: 'Not analysed',
            urgency: 'Not analysed',
            issueTheme: 'Not analysed',
            summary: 'AI analysis failed: ' + error.message,
            suggestedAction: 'Review manually.',
            draftReply: ''
          };
          logDebug_('AI_ERROR', locationName, error.message);
        }
      }

      Logger.log('NEW REVIEW FOUND');
      Logger.log('Location: ' + reviewData.locationName);
      Logger.log('Review ID: ' + reviewData.reviewId);
      Logger.log('Rating: ' + reviewData.starRating);

      if (testMode) {
        logDebug_('TEST_NEW_REVIEW_FOUND', reviewData.locationName, 'Review ID: ' + reviewData.reviewId);
        return;
      }

      sendReviewAlertEmail_(alertRecipients, reviewData);

      appendProcessedReview_({
        reviewId: reviewData.reviewId,
        locationId: reviewData.locationId,
        locationName: reviewData.locationName,
        starRating: reviewData.starRating,
        updateTime: reviewData.updateTime,
        alertSent: 'YES'
      });

      processedIds.add(reviewId);
      emailSentCount++;
    });
  });

  Logger.log('Monitor completed.');
  Logger.log('New reviews found: ' + newReviewCount);
  Logger.log('Emails sent: ' + emailSentCount);
}

/*******************************************************
 * One-time baseline function
 *
 * Run this once before going live so old reviews are marked
 * as already processed and do not trigger alerts.
 *******************************************************/
function seedExistingReviewsAsProcessed() {
  const settings = getSettings_();
  const reviewLimit = getReviewLimit_(settings);
  const locations = fetchGBPLocations_(GBP_MAIN_ACCOUNT);
  const processedIds = getProcessedReviewIds_();

  let addedCount = 0;

  locations.forEach(function(location) {
    const locationId = getLocationId_(location.name);
    const locationName = location.title || location.name;

    let reviews = [];

    try {
      reviews = fetchGBPReviews_(GBP_MAIN_ACCOUNT, location.name, reviewLimit);
    } catch (error) {
      logDebug_('BASELINE_ERROR', locationName, error.message);
      return;
    }

    reviews.forEach(function(review) {
      const reviewId = review.reviewId || '';
      if (!reviewId) return;
      if (processedIds.has(reviewId)) return;

      appendProcessedReview_({
        reviewId: reviewId,
        locationId: locationId,
        locationName: locationName,
        starRating: formatStarRating_(review.starRating || ''),
        updateTime: review.updateTime || '',
        alertSent: 'BASELINED'
      });

      processedIds.add(reviewId);
      addedCount++;
    });
  });

  Logger.log('Baseline completed. Existing reviews marked as processed: ' + addedCount);
}

/*******************************************************
 * Google Business Profile API helpers
 *******************************************************/
function fetchGBPLocations_(accountName) {
  let locations = [];
  let pageToken = '';

  do {
    let url =
      'https://mybusinessbusinessinformation.googleapis.com/v1/' +
      accountName +
      '/locations?readMask=name,title,storefrontAddress,metadata&pageSize=100';

    if (pageToken) {
      url += '&pageToken=' + encodeURIComponent(pageToken);
    }

    const responseText = callGoogleApi_(url);
    const data = JSON.parse(responseText);

    locations = locations.concat(data.locations || []);
    pageToken = data.nextPageToken || '';
  } while (pageToken);

  return locations;
}

function fetchGBPReviews_(accountName, locationName, pageSize) {
  const accountId = accountName.replace('accounts/', '');
  const locationId = locationName.replace('locations/', '');

  const url =
    'https://mybusiness.googleapis.com/v4/accounts/' +
    accountId +
    '/locations/' +
    locationId +
    '/reviews?pageSize=' +
    pageSize +
    '&orderBy=' +
    encodeURIComponent('updateTime desc');

  const responseText = callGoogleApi_(url);
  const data = JSON.parse(responseText);

  return data.reviews || [];
}

function callGoogleApi_(url) {
  const response = UrlFetchApp.fetch(url, {
    method: 'get',
    headers: {
      Authorization: 'Bearer ' + ScriptApp.getOAuthToken()
    },
    muteHttpExceptions: true
  });

  const statusCode = response.getResponseCode();
  const responseText = response.getContentText();

  if (statusCode !== 200) {
    throw new Error('Google Business Profile API request failed. HTTP ' + statusCode + ': ' + responseText);
  }

  return responseText;
}

/*******************************************************
 * AI layer
 *******************************************************/
function analyseReviewWithAI_(settings, review) {
  const provider = String(settings.AI_PROVIDER || '').toUpperCase();

  const prompt = buildAiPrompt_(review);

  if (provider === 'OPENAI') {
    return callOpenAI_(settings, prompt);
  }

  if (provider === 'GEMINI') {
    return callGemini_(settings, prompt);
  }

  throw new Error('AI_PROVIDER must be OPENAI or GEMINI when AI_ENABLED is YES.');
}

function buildAiPrompt_(review) {
  return [
    'You are supporting an internal review monitoring workflow.',
    'Analyse the review and return only valid JSON with these fields:',
    'sentiment, urgency, issueTheme, summary, suggestedAction, draftReply.',
    '',
    'Rules:',
    '- Do not include private speculation.',
    '- Do not overstate facts not present in the review.',
    '- Keep the draft reply polite, professional and human-review ready.',
    '- Do not say the reply has already been posted.',
    '',
    'Location: ' + review.locationName,
    'Rating: ' + review.starRating,
    'Review text: ' + review.comment
  ].join('\n');
}

function callOpenAI_(settings, prompt) {
  const apiKey = PropertiesService.getScriptProperties().getProperty('OPENAI_API_KEY');
  if (!apiKey) throw new Error('OPENAI_API_KEY is missing from Script Properties.');

  const model = settings.OPENAI_MODEL || 'REPLACE_WITH_MODEL_NAME';

  const payload = {
    model: model,
    messages: [
      { role: 'system', content: 'Return only valid JSON.' },
      { role: 'user', content: prompt }
    ],
    temperature: 0.2
  };

  const response = UrlFetchApp.fetch('https://api.openai.com/v1/chat/completions', {
    method: 'post',
    contentType: 'application/json',
    headers: {
      Authorization: 'Bearer ' + apiKey
    },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });

  const statusCode = response.getResponseCode();
  const responseText = response.getContentText();

  if (statusCode < 200 || statusCode >= 300) {
    throw new Error('OpenAI request failed. HTTP ' + statusCode + ': ' + responseText);
  }

  const data = JSON.parse(responseText);
  const content = data.choices && data.choices[0] && data.choices[0].message
    ? data.choices[0].message.content
    : '{}';

  return parseAiJson_(content);
}

function callGemini_(settings, prompt) {
  const apiKey = PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY');
  if (!apiKey) throw new Error('GEMINI_API_KEY is missing from Script Properties.');

  const model = settings.GEMINI_MODEL || 'REPLACE_WITH_MODEL_NAME';
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent?key=' + encodeURIComponent(apiKey);

  const payload = {
    contents: [
      {
        parts: [
          { text: prompt }
        ]
      }
    ],
    generationConfig: {
      temperature: 0.2
    }
  };

  const response = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });

  const statusCode = response.getResponseCode();
  const responseText = response.getContentText();

  if (statusCode < 200 || statusCode >= 300) {
    throw new Error('Gemini request failed. HTTP ' + statusCode + ': ' + responseText);
  }

  const data = JSON.parse(responseText);
  const content = data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts
    ? data.candidates[0].content.parts.map(function(part) { return part.text || ''; }).join('\n')
    : '{}';

  return parseAiJson_(content);
}

function parseAiJson_(content) {
  let clean = String(content || '').trim();
  clean = clean.replace(/^```json/i, '').replace(/^```/i, '').replace(/```$/i, '').trim();

  try {
    return JSON.parse(clean);
  } catch (error) {
    return {
      sentiment: 'Unclear',
      urgency: 'Review manually',
      issueTheme: 'Unclear',
      summary: clean.substring(0, 500),
      suggestedAction: 'Review manually.',
      draftReply: ''
    };
  }
}

/*******************************************************
 * Email alert
 *******************************************************/
function sendReviewAlertEmail_(toEmail, review) {
  const subject = buildEmailSubject_(review);
  const reviewerName = review.reviewerName || 'Not shown';
  const reviewText = review.comment || '[No written comment provided]';
  const reviewUpdated = formatDateTime_(review.updateTime);
  const profileUrl = review.profileUrl || 'Not available';
  const ai = review.ai || null;

  let body =
    'Dear Team,\n\n' +
    'A new Google Business Profile review has been posted.\n\n' +
    'Review details:\n\n' +
    'Location: ' + review.locationName + '\n' +
    'Rating: ' + review.starRating + '\n' +
    'Reviewer: ' + reviewerName + '\n' +
    'Review updated: ' + reviewUpdated + '\n' +
    'Review ID: ' + review.reviewId + '\n\n' +
    'Review comment:\n\n' +
    reviewText + '\n\n';

  if (ai) {
    body +=
      'AI support summary:\n\n' +
      'Sentiment: ' + (ai.sentiment || 'Not shown') + '\n' +
      'Urgency: ' + (ai.urgency || 'Not shown') + '\n' +
      'Issue theme: ' + (ai.issueTheme || 'Not shown') + '\n' +
      'Summary: ' + (ai.summary || 'Not shown') + '\n' +
      'Suggested action: ' + (ai.suggestedAction || 'Not shown') + '\n\n';

    if (ai.draftReply) {
      body += 'Draft response direction:\n\n' + ai.draftReply + '\n\n';
    }
  }

  body +=
    'Open Google Business Profile / Maps listing:\n' +
    profileUrl + '\n\n' +
    'Please review this feedback before taking any public action.\n\n' +
    'Kind regards,\n' +
    'Google Business Profile Reviews Monitor';

  MailApp.sendEmail({
    to: toEmail,
    subject: subject,
    body: body
  });

  logDebug_('EMAIL_SENT', review.locationName, 'Review ID: ' + review.reviewId + ' | Sent to: ' + toEmail);
}

function buildEmailSubject_(review) {
  const rating = String(review.rawStarRating || '').toUpperCase();

  if (rating === 'ONE' || rating === 'TWO') {
    return 'URGENT Business Profile Review Alert - ' + review.locationName + ' - ' + review.starRating;
  }

  if (rating === 'THREE') {
    return 'Business Profile Review Attention Needed - ' + review.locationName + ' - ' + review.starRating;
  }

  return 'New Business Profile Review Alert - ' + review.locationName + ' - ' + review.starRating;
}

/*******************************************************
 * Sheets and settings helpers
 *******************************************************/
function getSettings_() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SETTINGS_SHEET_NAME);
  if (!sheet) throw new Error('Settings sheet not found.');

  const values = sheet.getDataRange().getDisplayValues();
  const settings = {};

  for (let i = 1; i < values.length; i++) {
    const key = values[i][0];
    const value = values[i][1];
    if (key) settings[key.trim()] = value ? value.trim() : '';
  }

  return settings;
}

function getAlertRecipients_(settings) {
  const commonEmails = settings.COMMON_ALERT_EMAILS || '';
  const fallbackEmail = settings.ALERT_EMAIL || '';
  return cleanEmailList_(commonEmails || fallbackEmail);
}

function cleanEmailList_(emailList) {
  if (!emailList) return '';

  return String(emailList)
    .split(',')
    .map(function(email) { return email.trim(); })
    .filter(function(email) { return email; })
    .join(',');
}

function getReviewLimit_(settings) {
  const rawLimit = settings.MAX_REVIEWS_PER_LOCATION || '10';
  const parsed = parseInt(rawLimit, 10);
  if (isNaN(parsed) || parsed < 1) return 10;
  return parsed;
}

function isTestMode_(settings) {
  return String(settings.TEST_MODE || '').toUpperCase() === 'YES';
}

function isAiEnabled_(settings) {
  return String(settings.AI_ENABLED || '').toUpperCase() === 'YES';
}

function getProcessedReviewIds_() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(PROCESSED_SHEET_NAME);
  if (!sheet) throw new Error('Processed_Reviews sheet not found.');

  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return new Set();

  const values = sheet.getRange(2, 1, lastRow - 1, 1).getDisplayValues();

  const ids = values
    .map(function(row) { return row[0]; })
    .filter(function(id) { return id; });

  return new Set(ids);
}

function appendProcessedReview_(item) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(PROCESSED_SHEET_NAME);
  if (!sheet) throw new Error('Processed_Reviews sheet not found.');

  sheet.appendRow([
    item.reviewId,
    item.locationId,
    item.locationName,
    item.starRating,
    item.updateTime,
    new Date(),
    item.alertSent
  ]);
}

function logDebug_(type, locationName, message) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(DEBUG_SHEET_NAME);
  if (!sheet) return;

  sheet.appendRow([
    new Date(),
    type,
    locationName,
    message
  ]);
}

/*******************************************************
 * Formatting helpers
 *******************************************************/
function getLocationId_(locationName) {
  return String(locationName || '').replace('locations/', '');
}

function getLocationProfileUrl_(location) {
  if (location.metadata && location.metadata.mapsUri) return location.metadata.mapsUri;

  if (location.metadata && location.metadata.placeId) {
    return 'https://www.google.com/maps/search/?api=1&query=' +
      encodeURIComponent(location.title || location.name || '') +
      '&query_place_id=' +
      encodeURIComponent(location.metadata.placeId);
  }

  const locationName = location.title || location.name || '';
  if (!locationName) return 'Not available';

  return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(locationName);
}

function formatStarRating_(rating) {
  const map = {
    ONE: '1 star',
    TWO: '2 stars',
    THREE: '3 stars',
    FOUR: '4 stars',
    FIVE: '5 stars'
  };

  return map[rating] || rating || 'Rating not shown';
}

function formatDateTime_(dateTimeValue) {
  if (!dateTimeValue) return 'Not shown';

  try {
    return Utilities.formatDate(new Date(dateTimeValue), 'Europe/London', 'dd MMM yyyy, HH:mm');
  } catch (error) {
    return dateTimeValue;
  }
}

/*******************************************************
 * Test helpers
 *******************************************************/
function testFetchGBPAccounts() {
  const url = 'https://mybusinessaccountmanagement.googleapis.com/v1/accounts';
  const responseText = callGoogleApi_(url);
  Logger.log(responseText);
}

function testSendSampleEmail() {
  const settings = getSettings_();
  const recipients = getAlertRecipients_(settings);

  sendReviewAlertEmail_(recipients, {
    reviewId: 'sample_review_123',
    locationId: 'sample_location_001',
    locationName: 'Location A',
    profileUrl: 'https://www.google.com/maps',
    starRating: '5 stars',
    rawStarRating: 'FIVE',
    updateTime: new Date().toISOString(),
    reviewerName: 'Sample Reviewer',
    comment: 'This is a sample review used for testing the alert email.',
    ai: {
      sentiment: 'Positive',
      urgency: 'Low',
      issueTheme: 'General praise',
      summary: 'The reviewer left positive feedback.',
      suggestedAction: 'Thank the reviewer and consider using the theme in internal reporting.',
      draftReply: 'Thank you for sharing your feedback. We are pleased to hear about your positive experience.'
    }
  });
}
