/* Plan / entitlement configuration. CONFIG ONLY: nothing here is enforced and no prices are decided.
   `null` means "not decided yet". Change limits here later without touching the learning engine.
   Note: a site with no server cannot safely lock content (anyone can edit their own browser), so every learner
   currently gets everything. Enforcement needs server-verified entitlements, which come with the payment phase. */
CLI.plans = {
  enforced: false,
  note: 'Prices and limits are not final. Basic accessibility, account security and data export are never locked behind a plan.',
  order: ['free', 'casual', 'pro', 'premium'],
  items: {
    free:    { name: 'Free',    intent: 'A useful entry experience with defined limits.',            price: null, limits: { tiers: null, levels: null, worksheets: null, visualisations: null, offlineDownloads: null, devices: null, studyTools: null, storage: null } },
    casual:  { name: 'Casual',  intent: 'Affordable expansion beyond Free.',                         price: null, limits: { tiers: null, levels: null, worksheets: null, visualisations: null, offlineDownloads: null, devices: null, studyTools: null, storage: null } },
    pro:     { name: 'Pro',     intent: 'The main plan for serious learners.',                       price: null, limits: { tiers: null, levels: null, worksheets: null, visualisations: null, offlineDownloads: null, devices: null, studyTools: null, storage: null } },
    premium: { name: 'Premium', intent: 'The broadest access and enhanced capabilities.',            price: null, limits: { tiers: null, levels: null, worksheets: null, visualisations: null, offlineDownloads: null, devices: null, studyTools: null, storage: null } }
  }
};
CLI.entitled = function () { return true; };   /* replaced by a server-verified check when plans are enforced */
