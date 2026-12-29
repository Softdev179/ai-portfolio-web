// Demo scenarios for FraudStream. Each one first replays a normal week of card history (the
// model's streaming features compare a transaction with the card's own past), then the
// scenario's transactions. Times are anchored to today's UTC midnight because the model's
// hour-of-day and night features use UTC.

const DAY = 86_400_000;
const HOUR = 3_600_000;
const MIN = 60_000;

export const MCC_NAMES = {
  5411: 'Grocery', 5812: 'Restaurant', 5541: 'Fuel', 4111: 'Local transport', 5912: 'Pharmacy',
  5311: 'Department store', 4511: 'Airline', 7011: 'Hotel', 5732: 'Electronics', 5944: 'Jewellery',
  6051: 'Crypto / quasi-cash', 5815: 'Digital goods',
};

export const COUNTRIES = ['IN', 'AE', 'SG', 'GB', 'US', 'TH', 'NG', 'RU'];

export function utcMidnight(now = Date.now()) {
  return Math.floor(now / DAY) * DAY;
}

let seq = 0;
function txn(card, ts, amount, mcc, merchant, { country = 'IN', device = 'dev-home', channel = 'POS' } = {}) {
  seq += 1;
  return {
    txn_id: `${card}-${seq}`, card_id: card, ts, amount, merchant_id: merchant, mcc,
    country, home_country: 'IN', device_id: device, channel,
  };
}

/** Six days of ordinary spending: groceries, lunch, a department store, all at home on one phone. */
export function cardHistory(card, base) {
  const out = [];
  for (let d = 6; d >= 1; d -= 1) {
    out.push(txn(card, base - d * DAY + 10 * HOUR, 640, '5411', 'M00011'));
    out.push(txn(card, base - d * DAY + 13 * HOUR, 380, '5812', 'M00012'));
    out.push(txn(card, base - d * DAY + 19 * HOUR, 1150, '5311', 'M00013'));
  }
  return out;
}

export const SCENARIOS = [
  {
    id: 'normal',
    title: 'Everyday purchase',
    story: 'Groceries at the usual shop, on the usual phone, in the afternoon.',
    build: (card, base) => [txn(card, base + 11 * HOUR, 720, '5411', 'M00011')],
  },
  {
    id: 'card_testing',
    title: 'Card testing, then cash-out',
    story: 'A fraudster checks the stolen card with tiny online payments at new merchants from a new device, then buys crypto.',
    build: (card, base) => [
      ...[2, 5, 1, 9, 3, 7].map((amt, i) =>
        txn(card, base + 15 * HOUR + i * 2 * MIN, amt, '5815', `MX${i}`, { device: 'dev-new', channel: 'ONLINE' })),
      txn(card, base + 15 * HOUR + 20 * MIN, 14800, '6051', 'MX9', { device: 'dev-new', channel: 'ONLINE' }),
    ],
  },
  {
    id: 'takeover',
    title: 'Account takeover abroad',
    story: 'At 2 am UTC, an unknown device in another country spends 10 to 20 times the usual amount on jewellery and electronics.',
    build: (card, base) => [[9800, '5944'], [16500, '5732'], [24000, '6051']].map(([amt, mcc], i) =>
      txn(card, base + 2 * HOUR + 10 * MIN + i * 12 * MIN, amt, mcc, `MT${i}`,
        { country: 'NG', device: 'dev-unknown', channel: 'ONLINE' })),
  },
  {
    id: 'trip',
    title: 'Genuine trip abroad',
    story: 'The cardholder pays for a hotel and dinner in Singapore with their own phone. Foreign is not the same as fraud.',
    build: (card, base) => [
      txn(card, base + 12 * HOUR, 6200, '7011', 'MH1', { country: 'SG' }),
      txn(card, base + 14 * HOUR, 1400, '5812', 'MH2', { country: 'SG' }),
    ],
  },
];

export function newCardId() {
  return `demo-${Math.random().toString(36).slice(2, 10)}`;
}

/** A transaction typed in the form, scored on the same card after the scenario. */
export function customTxn(card, { amount, mcc, country, channel, newDevice, hourUtc }, base, lastTs) {
  const ts = Math.max(base + hourUtc * HOUR, (lastTs || 0) + MIN);
  return txn(card, ts, Number(amount), mcc, `MC${Math.floor(Math.random() * 9000) + 1000}`,
    { country, channel, device: newDevice ? 'dev-other' : 'dev-home' });
}

export function decisionTone(decision) {
  return { APPROVE: 'approve', REVIEW: 'review', BLOCK: 'block' }[decision] || 'neutral';
}
