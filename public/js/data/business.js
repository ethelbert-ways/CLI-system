/* CLI business and policy details (UMD). EVERY value in [BRACKETS] is a placeholder the legally responsible owner must replace.
   Nothing here is invented. Legal pages stay marked DRAFT until every required field is filled AND a review is recorded. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.CLI = root.CLI || {}; root.CLI.business = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var business = {
    productName: 'CLI (Cognitive Learning Interface)',
    legalName: '[LEGAL BUSINESS NAME]',
    tradingName: '[TRADING NAME OR SOLE PROPRIETOR BRAND]',
    entityType: '[BUSINESS TYPE: sole proprietor or company]',
    address: '[BUSINESS ADDRESS]',
    supportEmail: '[SUPPORT EMAIL]',
    governingJurisdiction: '[GOVERNING JURISDICTION]',
    effectiveDate: '[EFFECTIVE DATE]',
    dataRetentionPeriod: '[DATA RETENTION PERIOD]',
    minimumAge: '[MINIMUM AGE FOR ACCOUNTS]',
    refundWindow: '[REFUND WINDOW AND CONDITIONS]',
    paymentProviderDisclosure: '[PADDLE MERCHANT OF RECORD DISCLOSURE: use the exact current wording from Paddle seller guidance]',
    emailProvider: '[TRANSACTIONAL EMAIL PROVIDER, or "none"]',
    hostingProvider: '[HOSTING AND DATABASE PROVIDERS AND REGIONS]',
    productionDomain: '[PRODUCTION DOMAIN]',
    androidPackageName: '[ANDROID PACKAGE NAME]',
    taxStatement: '[TAX TREATMENT STATEMENT: confirm against current Paddle seller terms]',
    liabilityClause: '[LIABILITY LIMITATION CLAUSE: to be written by a qualified legal adviser]',
    disputeClause: '[DISPUTE RESOLUTION CLAUSE]',
    transferStatement: '[INTERNATIONAL DATA TRANSFER STATEMENT]',
    rightsStatement: '[STATEMENT OF RIGHTS UNDER THE APPLICABLE DATA PROTECTION LAW]',
    childrenStatement: '[CHILDREN\'S DATA STATEMENT]',
    renewalNoticeStatement: '[PRICE CHANGE NOTICE PERIOD]',
    statutoryRightsStatement: '[STATUTORY CONSUMER RIGHTS STATEMENT]',
    appWarrantyClause: '[APP WARRANTY AND LIABILITY CLAUSE]',
    supportResponseTime: '[SUPPORT RESPONSE TIME]',
    reviewedBy: null,       /* name/role of the legal reviewer once the pages have been reviewed */
    reviewedOn: null,       /* YYYY-MM-DD */
    versions: { terms: '0.1-draft', privacy: '0.1-draft', refund: '0.1-draft', aup: '0.1-draft', disclaimer: '0.1-draft', cookies: '0.1-draft', app: '0.1-draft' }
  };
  var REQUIRED = ['legalName', 'tradingName', 'entityType', 'address', 'supportEmail', 'governingJurisdiction', 'effectiveDate', 'dataRetentionPeriod', 'minimumAge', 'refundWindow', 'paymentProviderDisclosure', 'emailProvider', 'hostingProvider', 'productionDomain', 'taxStatement', 'liabilityClause', 'disputeClause', 'transferStatement', 'rightsStatement', 'childrenStatement', 'renewalNoticeStatement', 'statutoryRightsStatement', 'appWarrantyClause', 'supportResponseTime'];
  function isPlaceholder(v) { return v == null || v === '' || /^\[[^\]]+\]$/.test(String(v).trim()); }
  function missing(b) { b = b || business; return REQUIRED.filter(function (k) { return isPlaceholder(b[k]); }); }
  function readiness(b) {
    b = b || business; var m = missing(b), notes = [];
    if (m.length) notes.push(m.length + ' required detail(s) still placeholders');
    if (!b.reviewedBy || !b.reviewedOn) notes.push('no recorded legal review');
    if (Object.keys(b.versions).some(function (k) { return /draft/i.test(b.versions[k]); })) notes.push('policy versions are still marked draft');
    return { ready: notes.length === 0, missing: m, notes: notes };
  }
  return { business: business, REQUIRED: REQUIRED, isPlaceholder: isPlaceholder, missing: missing, readiness: readiness };
});
