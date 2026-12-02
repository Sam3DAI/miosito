import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readGitBlobBuffer} from './git-binary-reader.mjs';
import {assertOfflineConsentMarkup,beforeOfflineConsentMarkup,offlineConsentMarkup} from './offline-consent-literals.mjs';
import {media50r1,mediaAssets50r1,mediaFiles50r1,beforeAcquisitionCsp,beforeLocalMedia50R1,assertMediaDelta50R1,assertMediaFile50R1,assertMediaSources50R1,assertNoCloudinary50R1,isMediaProduct50R1} from './local-media50r1.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
test('ACQ01 requires the exact consent UI and disclosure while preserving unrelated changes for older oracles',()=>{
 assertOfflineConsentMarkup(root);
 const unrelated='\n<!-- UNREVIEWED_ACQ01_CHANGE -->\n';
 for(const [file,hunks] of Object.entries(offlineConsentMarkup.edits)){
  const old=readGitBlobBuffer(offlineConsentMarkup.baseline,file,root).buffer.toString('utf8').replaceAll('\r\n','\n');
  const current=fs.readFileSync(path.join(root,file),'utf8').replaceAll('\r\n','\n');
  assert.equal(beforeOfflineConsentMarkup(file,current+unrelated),old+unrelated);
  assert.equal(beforeOfflineConsentMarkup(file,current.replaceAll('\n','\r\n')),old);
  assert.equal(beforeOfflineConsentMarkup(file,old),old);
  for(const {before,after} of hunks){
   for(const changed of [before,after+after,after+unrelated]){
    const mutation=current.replace(after,changed);
    assert.notEqual(mutation,current);
    assert.notEqual(beforeOfflineConsentMarkup(file,mutation),old);
   }
  }
  assert.equal(beforeOfflineConsentMarkup(file+'.unrelated',current),current);
 }
});
test('50R1 complete exact source/metadata/media gate',()=>assert.equal(assertMediaSources50R1(root).result,'PASS'));
for(const file of Object.keys(media50r1.edits))test('50R1 rejects an unrelated mutation: '+file,()=>{
 const original=readGitBlobBuffer(media50r1.baseline,file,root).buffer;
 const current=fs.readFileSync(path.join(root,file),'utf8');
 assert.throws(()=>assertMediaDelta50R1(file,current+'\nUNAUTHORIZED',original));
 assert.notEqual(beforeLocalMedia50R1(file,current+'\nUNAUTHORIZED'),original.toString().replaceAll('\r\n','\n'));
 assert.equal(beforeLocalMedia50R1(file,original),original.toString().replaceAll('\r\n','\n'),'historical reconstruction is idempotent');
 // The multiline Eleventy fixture must mutate both checkout representations.
 // Only in-memory fixtures change; source files and the product oracle do not.
 const formats=file==='eleventy.config.js'?['LF','CRLF']:['AS_READ'];
 for(const format of formats){
  const represent=value=>format==='AS_READ'?value:value.replaceAll('\r\n','\n').replaceAll('\n',format==='LF'?'\n':'\r\n');
  const fixture=represent(beforeAcquisitionCsp(file,current));
  assert.doesNotThrow(()=>assertMediaDelta50R1(file,fixture,original),'unaltered product must pass: '+format);
  for(const edit of media50r1.edits[file]){
   const literal=represent(edit.after);
   assert.equal(fixture.split(literal).length,2,'mutation target must occur exactly once: '+format);
   for(const replacement of ['',literal+literal]){
    const mutated=fixture.replace(literal,replacement);
    assert.notEqual(mutated,fixture,'intentional mutation must actually be applied: '+format);
    assert.throws(()=>assertMediaDelta50R1(file,mutated,original),'missing or duplicated authorized hunk must fail: '+format);
   }
  }
 }
});
test('50R1 no wildcard media directory allowance',()=>assert.equal(isMediaProduct50R1('assets/media-local50r1/unreviewed.webp',root),false));
test('50R1 rejects truncated, corrupted and swapped media',()=>{
 for(const record of mediaAssets50r1){const b=fs.readFileSync(path.join(root,record.file));assert.throws(()=>assertMediaFile50R1(record.file,b.subarray(0,-1)));const corrupt=Buffer.from(b);corrupt[corrupt.length-1]^=1;assert.throws(()=>assertMediaFile50R1(record.file,corrupt));}
 assert.throws(()=>assertMediaFile50R1(mediaFiles50r1[0],fs.readFileSync(path.join(root,mediaFiles50r1[1]))));
});
test('50R1 rejects direct, percent-escaped and JS-escaped provider references',()=>{
 for(const x of ['https://res.cloudinary.com/image','https://res.%63loudinary.com','https://res.\\u0063loudinary.com','https://res.\\x63loudinary.com'])assert.throws(()=>assertNoCloudinary50R1(x,'mutation'));
 assertNoCloudinary50R1('/assets/media-local50r1/demo-ar-icon.webp','local');
});
test('50R1 preserves viewer logic beyond the nine asset URLs and comment',()=>{
 assert.equal(media50r1.edits['js/configuratori-3d-2d.js'].length,10);
 assert.equal(media50r1.edits['js/configuratori-3d-2d.js'].filter(x=>x.before.startsWith('https://')).length,9);
 assert.throws(()=>assertMediaDelta50R1('js/configuratori-3d-2d.js',fs.readFileSync(path.join(root,'js/configuratori-3d-2d.js'),'utf8').replace('TRILINEAR_SAMPLINGMODE','NEAREST_SAMPLINGMODE'),readGitBlobBuffer(media50r1.baseline,'js/configuratori-3d-2d.js',root).buffer));
});
test('50R1 removes exactly three CSP host occurrences without changing Google',()=>{
 const edits=media50r1.edits['src/_includes/partials/seo-head.njk'];assert.equal(edits.length,3);
 for(const e of edits)assert.equal(e.before.replace(' https://res.cloudinary.com',''),e.after);
});

test('acquisizione consente solo due percorsi Ads nel connect-src del configuratore',()=>{
 const file='src/_includes/partials/seo-head.njk';
 const current=fs.readFileSync(path.join(root,file),'utf8');
 const original=readGitBlobBuffer(media50r1.baseline,file,root).buffer;
 const endpoint='https://www.google.com/pagead/1p-conversion/17512988470/';
 assert.notEqual(beforeAcquisitionCsp(file,current),current.replaceAll('\r\n','\n'));
 for(const invalid of ['https://www.google.com',endpoint.replace('/17512988470/','/'),endpoint.replace('https:','http:')]){
  const mutated=current.replace(endpoint,invalid);
  assert.notEqual(mutated,current);
  assert.throws(()=>assertMediaDelta50R1(file,mutated,original));
 }
});
