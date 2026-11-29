import assert from 'node:assert/strict';
import { classifyReceiptItemLocally } from '../src/services/categoryClassifier';
import {
  buildStoreDisjointSplit,
  computeCharacterErrorRate,
} from '../src/services/evaluation';
import { extractReceiptFields } from '../src/services/receiptExtractor';

// 1. Verify CER metric behavior
const exact = computeCharacterErrorRate('合計 ¥1,280', '合計 ¥1,280');
assert.equal(exact.cer, 0);

const noisy = computeCharacterErrorRate('合計 ¥1,280', '合計 ¥1,288');
assert.ok(noisy.cer > 0 && noisy.cer < 0.2);

// 2. Verify separated receipt extractor (zero GenAI)
const sampleJpReceipt = [
  'セブン-イレブン 千代田店',
  '2026年11月28日 14:22',
  'おにぎり 鮭 ¥180',
  '緑茶 600ml ¥140',
  '小計 ¥320',
  '消費税(8%) ¥25',
  '合計 ¥345',
].join('\n');

const parsed = extractReceiptFields({
  text: sampleJpReceipt,
  sourceVariant: 'user_corrected',
});
assert.equal(parsed.currency, 'JPY');
assert.equal(parsed.purchaseDate, '2026-11-28');
assert.equal(parsed.totalAmount, 345);
assert.equal(parsed.items.length, 2);

// 3. Verify separated rule-based category classifier (zero GenAI)
const cat = classifyReceiptItemLocally(parsed.items[0].name, parsed.storeName);
assert.ok(cat.categoryId);

// 4. Verify store-disjoint benchmark split prevents leakage
const split = buildStoreDisjointSplit([
  {
    sampleId: 'a1',
    countryCode: 'JP',
    language: 'ja',
    receiptType: 'convenience',
    storeKey: 'seven_11',
    groundTruthText: 'a',
  },
  {
    sampleId: 'a2',
    countryCode: 'JP',
    language: 'ja',
    receiptType: 'convenience',
    storeKey: 'seven_11',
    groundTruthText: 'b',
  },
  {
    sampleId: 'b1',
    countryCode: 'MY',
    language: 'en',
    receiptType: 'supermarket',
    storeKey: 'speedmart',
    groundTruthText: 'c',
  },
  {
    sampleId: 'c1',
    countryCode: 'US',
    language: 'en',
    receiptType: 'invoice',
    storeKey: 'acme_supplies',
    groundTruthText: 'd',
  },
]);
assert.equal(split.hasOverlapBetweenTrainAndEval, false);
assert.equal(split.distinctStores, 3);

console.log('mobile CER + receipt extraction + store-disjoint checks passed!');
