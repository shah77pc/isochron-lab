import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DESIGN, fitLif, lifPeriod, simulateLif, pulseSchedule, interpolate, runAtlas } from './atlas.mjs';
const near=(a,b,t)=>assert.ok(Math.abs(a-b)<=t, a+' vs '+b);
test('rate and derivative gain calibration recovers target; rejects unidentifiable inputs',()=>{
 const p=fitLif(15,3);
 near(lifPeriod(p.baselineCurrent,p),15,1e-10);
 near(p.analyticGainHzPerCurrent,3,1e-10);
 assert.throws(()=>fitLif(1,3));
 assert.throws(()=>fitLif(15,0));
});
test('analytic LIF event from anchor matches fitted period and no-spike weak drive',()=>{
 const p=fitLif(15,3), run=simulateLif({p,dtMs:.05,durationMs:45,currentAt:()=>p.baselineCurrent});
 near(run.spikeTimesMs[0],15,1e-8);
 assert.equal(simulateLif({p,dtMs:.05,durationMs:45,currentAt:()=>p.rheobase*.9}).spikeTimesMs.length,0);
 assert.equal(run.voltageMv.length,901);
});
test('pulse charge preserved and requested phases are rounded to actual grid',()=>{
 const pulses=pulseSchedule(15,.05,[.23,.59],[.2,-.1],.2);
 near(pulses[0].amplitude*pulses[0].widthMs,.2,1e-10);
 near(pulses[1].amplitude*pulses[1].widthMs,-.1,1e-10);
 near(pulses[0].startMs/.05,Math.round(pulses[0].startMs/.05),1e-10);
 assert.ok(pulses[0].endMs<pulses[1].startMs);
});
test('composition interpolation is linear only inside valid measured phase support',()=>{
 const points=[{realizedPhase:.2,advanceMs:0,status:'ok'},{realizedPhase:.6,advanceMs:2,status:'ok'}];
 near(interpolate(points,.4),1,1e-10);
 assert.equal(interpolate(points,.1),null);
 assert.equal(interpolate(points,.8),null);
 assert.equal(interpolate([{...points[0],status:'unresolved'},points[1]],.4),null);
});
test('actual experiment deterministic, bounded, complete data and uncertainty handling',async()=>{
 const expected=JSON.parse(await readFile(new URL('./results/atlas.json',import.meta.url),'utf8'));
 const actual=runAtlas();
 assert.deepEqual(actual,expected,'saved measured artifact exact deterministic replay');
 assert.equal(actual.design.phases.length,12);
 assert.equal(actual.summary.calibrationOk,2);
 assert.equal(actual.summary.singleTrials,2*2*12*3*2);
 assert.equal(actual.summary.pairedTrials,2*2*3*2);
 assert.equal(actual.refinements.length,actual.summary.singleTrials/2);
 assert.equal(actual.pairRefinement.length,actual.summary.pairedTrials/2);
 for(const row of actual.singles){
  if(row.status==='ok'){
   near(row.shamPeriodMs-row.nextSpikeMs,row.advanceMs,1e-10);
   assert.ok(row.spikeTimesMs.length>0);
   near(row.spikeTimesMs[0],row.nextSpikeMs,1e-10);
  }
 }
 for(const row of actual.paired){
  if(row.compositionResidualMs!==null)near(row.advanceMs-row.compositionPredictionMs,row.compositionResidualMs,1e-10);
  assert.ok(!DESIGN.phases.includes(row.requestedPhases[0])&&!DESIGN.phases.includes(row.requestedPhases[1]),'pair phases held out');
 }
 for(const r of actual.cross){
  if(r.robustSignDiscordance!==null)assert.equal(r.status,'stable');
 }
 assert.equal(actual.quoteIllustration.syntheticOnly,true);
 assert.equal(actual.quoteIllustration.notTrading,true);
 assert.equal(actual.quoteIllustration.timingDifferenceAboveDeclaredUncertainty,
   Math.abs(actual.quoteIllustration.eventTimeDisagreementMs)>DESIGN.decisionUncertaintyMs);
});

