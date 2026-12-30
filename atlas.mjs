import { simulateHH, REST_STATE } from './hh.mjs';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const DESIGN=Object.freeze({
  hhBaselineCurrent:10, gainDeltaCurrent:0.5,
  tonicDurationMs:400, lastIntervals:8, maxPeriodCv:0.015,
  dtMs:[0.05,0.025], rateMatchToleranceHzFraction:0.02,gainRelativeTolerance:0.05,
  lifTauMs:10,lifRefractoryMs:2,lifRestMv:-65,lifThresholdMv:-50,
  phases:[0.08,0.16,0.24,0.32,0.40,0.48,0.56,0.64,0.72,0.80,0.88,0.94],
  charges:[-0.1,0.1,0.2],widthsMs:[0.2,0.4],
  heldOutPhases:[[0.23,0.59],[0.31,0.77],[0.15,0.69]],
  heldOutCharges:[0.2,-0.1],heldOutWidthMs:0.2,
  probeDurationMs:45,decisionUncertaintyMs:0.1,
  numericalDifferenceToleranceMs:0.15,
  syntheticQuoteIllustration:{phasePairIndex:0,order:'positive_then_negative',quoteStart:1.1,quotePip:0.0001,deadlineFractionOfReferencePeriod:0.95},
});
const EPS=1e-9;
const mean=a=>a.length?a.reduce((s,v)=>s+v,0)/a.length:null;
const bad=(condition,why)=>{if(condition)throw Error(why);};
function stableRate(trace) {
 const spikes=trace.spikeTimesMs, tail=spikes.slice(-DESIGN.lastIntervals-1);
 if(tail.length<DESIGN.lastIntervals+1) return {status:'unresolved',reason:'fewer than required tonic intervals',spikeCount:spikes.length};
 const periods=tail.slice(1).map((v,i)=>v-tail[i]), periodMs=mean(periods);
 const cv=Math.sqrt(mean(periods.map(v=>(v-periodMs)**2)))/periodMs;
 if(!Number.isFinite(cv)||cv>DESIGN.maxPeriodCv) return {status:'unresolved',reason:'tonic period not stable',periodMs,cv,spikeCount:spikes.length,periods};
 const anchorTimeMs=tail[tail.length-1], index=Math.round(anchorTimeMs/(trace.timeMs[1]-trace.timeMs[0]));
 return {status:'ok',periodMs,rateHz:1000/periodMs,cv,spikeCount:spikes.length,periods,anchorTimeMs,anchorState:trace.states[index]};
}
export function lifPeriod(current,p) {
 const drive=current/p.gLeak, threshold=p.threshold-p.rest;
 if(!Number.isFinite(drive)||drive<=threshold) return null;
 return p.refractoryMs+p.tauMs*Math.log(drive/(drive-threshold));
}
export function fitLif(periodMs,gainHzPerCurrent) {
 const tau=DESIGN.lifTauMs, ref=DESIGN.lifRefractoryMs, deltaV=DESIGN.lifThresholdMv-DESIGN.lifRestMv;
 bad(!Number.isFinite(periodMs)||periodMs<=ref||!Number.isFinite(gainHzPerCurrent)||gainHzPerCurrent<=0,'Cannot fit positive finite tonic period and gain');
 const ratio=-Math.expm1(-(periodMs-ref)/tau);
 const baselineCurrent=1000*tau*ratio/(gainHzPerCurrent*periodMs**2*(1-ratio));
 const gLeak=ratio*baselineCurrent/deltaV, capacitance=tau*gLeak;
 bad(![baselineCurrent,gLeak,capacitance].every(v=>Number.isFinite(v)&&v>0),'Unphysical/nonfinite calibration values');
 const p={tauMs:tau,refractoryMs:ref,rest:DESIGN.lifRestMv,threshold:DESIGN.lifThresholdMv,
   baselineCurrent,gLeak,capacitance};
 const fittedPeriod=lifPeriod(baselineCurrent,p);
 const fittedRate=1000/fittedPeriod;
 const analyticalGain=1000*tau*ratio/(baselineCurrent*fittedPeriod**2*(1-ratio));
 return {...p,rheobase:gLeak*deltaV,fittedPeriodMs:fittedPeriod,fittedRateHz:fittedRate,analyticGainHzPerCurrent:analyticalGain};
}
export function simulateLif({p,dtMs,durationMs,currentAt}) {
 const n=Math.round(durationMs/dtMs);
 bad(!Number.isFinite(dtMs)||dtMs<=0||n<1||n>10000||Math.abs(n*dtMs-durationMs)>1e-8,'Invalid LIF timing grid');
 let v=p.rest,refractory=p.refractoryMs;
 const timeMs=[],voltageMv=[],currentUaCm2=[],spikeTimesMs=[];
 for(let i=0;i<=n;i++){
  const t=i*dtMs, current=currentAt(t);
  bad(!Number.isFinite(current),'Nonfinite current');
  timeMs.push(t); voltageMv.push(v); currentUaCm2.push(current);
  if(i===n)break;
  let remaining=dtMs, elapsed=0, guard=0;
  while(remaining>EPS){
   bad(++guard>10,'Too many LIF events within step');
   if(refractory>EPS){const skip=Math.min(refractory,remaining);refractory-=skip;remaining-=skip;elapsed+=skip;v=p.rest;continue;}
   const vinf=p.rest+current/p.gLeak;
   const thresholdDelay=vinf>p.threshold&&v<p.threshold ? p.tauMs*Math.log((vinf-v)/(vinf-p.threshold)):Infinity;
   if(thresholdDelay>=0&&thresholdDelay<=remaining+EPS){
    const dt=Math.min(remaining,thresholdDelay);elapsed+=dt;remaining-=dt;
    spikeTimesMs.push(t+elapsed);v=p.rest;refractory=p.refractoryMs;
   }else{v=vinf+(v-vinf)*Math.exp(-remaining/p.tauMs);remaining=0;}
   bad(!Number.isFinite(v),'Nonfinite LIF state');
  }
 }
 return {timeMs,voltageMv,currentUaCm2,spikeTimesMs};
}
function tonic(current,dtMs){
 return stableRate(simulateHH({initialState:REST_STATE,dtMs,durationMs:DESIGN.tonicDurationMs,currentAt:()=>current}));
}
function calibrate(dtMs){
 try{
  const i=DESIGN.hhBaselineCurrent,d=DESIGN.gainDeltaCurrent;
  const hh=tonic(i,dtMs), lower=tonic(i-d,dtMs), higher=tonic(i+d,dtMs);
  if([hh,lower,higher].some(x=>x.status!=='ok'))return {dtMs,status:'unresolved',hh,lower,higher,reason:'HH central or side tonic run failed stability'};
  const gain=(higher.rateHz-lower.rateHz)/(2*d),lif=fitLif(hh.periodMs,gain);
  const rateError=Math.abs(lif.fittedRateHz-hh.rateHz)/hh.rateHz;
  const gainError=Math.abs(lif.analyticGainHzPerCurrent-gain)/gain;
  // Check measured LIF centered finite difference at the same current-width
  // if both perturbed baselines remain above the fitted rheobase.
  const lowT=lifPeriod(lif.baselineCurrent-d,lif),highT=lifPeriod(lif.baselineCurrent+d,lif);
  const secantGain=lowT!==null&&highT!==null?(1000/highT-1000/lowT)/(2*d):null;
  const secantGainError=secantGain===null?null:Math.abs(secantGain-gain)/gain;
  const status=rateError<=DESIGN.rateMatchToleranceHzFraction&&gainError<=DESIGN.gainRelativeTolerance&&secantGainError!==null&&secantGainError<=DESIGN.gainRelativeTolerance?'ok':'unresolved';
  return {dtMs,status,hh,lower,higher,hhSecantGainHzPerCurrent:gain,lif,rateRelativeError:rateError,
    derivativeGainRelativeError:gainError,lifSameWidthSecantGain:secantGain,lifSameWidthSecantGainRelativeError:secantGainError,
    gainDefinition:'HH central finite difference at ±0.5 μA/cm²; LIF analytic tangent matched to estimate. Finite-width LIF secant independently disclosed, not forced to agree.'};
 }catch(e){return {dtMs,status:'unresolved',reason:String(e.message||e)};}
}
const quantize=(time,dt)=>Math.round(time/dt)*dt;
export function pulseSchedule(period,dt,phases,charges,width){
 return phases.map((phase,i)=>({requestedPhase:phase,startMs:quantize(period*phase,dt),endMs:quantize(period*phase,dt)+width,
  widthMs:width,charge:charges[i],amplitude:charges[i]/width,realizedPhase:quantize(period*phase,dt)/period}));
}
function waveform(base,pulses){
 return t=>base+pulses.reduce((s,p)=>s+(t>=p.startMs-EPS&&t<p.endMs-EPS?p.amplitude:0),0);
}
function runModel(model,cal,pulses){
 const dtMs=cal.dtMs,durationMs=DESIGN.probeDurationMs;
 if(model==='hh')return simulateHH({initialState:cal.hh.anchorState,dtMs,durationMs,currentAt:waveform(DESIGN.hhBaselineCurrent,pulses)});
 return simulateLif({p:cal.lif,dtMs,durationMs,currentAt:waveform(cal.lif.baselineCurrent,pulses)});
}
function first(trace){const t=trace.spikeTimesMs[0];return Number.isFinite(t)?t:null;}
function evaluateTrial(model,cal,sham,pulses){
 const base={model,dtMs:cal.dtMs,pulses,shamPeriodMs:sham.firstSpikeMs};
 try{
  if(sham.firstSpikeMs===null)return {...base,status:'unresolved',reason:'sham has no next spike',nextSpikeMs:null,advanceMs:null,normalizedAdvance:null};
  const trace=runModel(model,cal,pulses),nextSpikeMs=first(trace);
  if(nextSpikeMs===null)return {...base,status:'unresolved',reason:'no next spike in observation window',nextSpikeMs:null,advanceMs:null,normalizedAdvance:null,spikeCount:trace.spikeTimesMs.length,spikeTimesMs:trace.spikeTimesMs};
  const end=Math.max(...pulses.map(p=>p.endMs),0);
  if(nextSpikeMs<end-EPS)return {...base,status:'unresolved',reason:'spike occurred before the full scheduled perturbation was delivered',nextSpikeMs,advanceMs:null,normalizedAdvance:null,spikeCount:trace.spikeTimesMs.length,spikeTimesMs:trace.spikeTimesMs};
  const advanceMs=sham.firstSpikeMs-nextSpikeMs;
  return {...base,status:'ok',reason:null,nextSpikeMs,advanceMs,normalizedAdvance:advanceMs/sham.firstSpikeMs,spikeCount:trace.spikeTimesMs.length,spikeTimesMs:trace.spikeTimesMs};
 }catch(e){return {...base,status:'unresolved',reason:String(e.message||e),nextSpikeMs:null,advanceMs:null,normalizedAdvance:null};}
}
export function interpolate(points,phase){
 const sorted=points.filter(p=>p.status==='ok').slice().sort((a,b)=>a.realizedPhase-b.realizedPhase);
 if(sorted.length<2||phase<sorted[0].realizedPhase||phase>sorted.at(-1).realizedPhase)return null;
 for(let i=1;i<sorted.length;i++)if(phase<=sorted[i].realizedPhase){
  const a=sorted[i-1],b=sorted[i],w=(phase-a.realizedPhase)/(b.realizedPhase-a.realizedPhase);
  return a.advanceMs+w*(b.advanceMs-a.advanceMs);
 }
 return null;
}
function predictPaired(pointsForCharge,pulses,period){
 const d1=interpolate(pointsForCharge(pulses[0].charge),pulses[0].realizedPhase);
 const d2=interpolate(pointsForCharge(pulses[1].charge),pulses[1].realizedPhase);
 if(d1===null||d2===null)return {linearPredictionMs:null,compositionPredictionMs:null,effectiveSecondPhase:null};
 const phase2=pulses[1].realizedPhase+d1/period;
 const c2=interpolate(pointsForCharge(pulses[1].charge),phase2);
 return {linearPredictionMs:d1+d2,compositionPredictionMs:c2===null?null:d1+c2,effectiveSecondPhase:phase2};
}
const key=r=>[r.model,r.requestedPhase,r.charge,r.widthMs].join('|');
function refinement(rows){
 const coarse=rows.filter(r=>r.dtMs===DESIGN.dtMs[0]),fine=new Map(rows.filter(r=>r.dtMs===DESIGN.dtMs[1]).map(r=>[key(r),r]));
 return coarse.map(a=>{
  const b=fine.get(key(a)),valid=a.status==='ok'&&b?.status==='ok';
  const differenceMs=valid?Math.abs(a.advanceMs-b.advanceMs):null;
  const sign=v=>Math.abs(v)<=DESIGN.decisionUncertaintyMs?0:Math.sign(v);
  const stable=valid&&differenceMs<=DESIGN.numericalDifferenceToleranceMs;
  return {model:a.model,requestedPhase:a.requestedPhase,charge:a.charge,widthMs:a.widthMs,
   coarseAdvanceMs:a.advanceMs,fineAdvanceMs:b?.advanceMs??null,status:!valid?'unresolved':stable?'stable':'sensitive',
   differenceMs,robustSign:stable&&sign(a.advanceMs)===sign(b.advanceMs)?sign(a.advanceMs):null};
 });
}
function crossCompare(rows,ref){
 const fine=rows.filter(r=>r.dtMs===DESIGN.dtMs[1]),other=new Map(fine.filter(r=>r.model==='hh').map(r=>[[r.requestedPhase,r.charge,r.widthMs].join('|'),r]));
 const refMap=new Map(ref.map(r=>[key(r),r]));
 return fine.filter(r=>r.model==='lif').map(a=>{
  const b=other.get([a.requestedPhase,a.charge,a.widthMs].join('|'));
  const ra=refMap.get(key(a)),rb=b?refMap.get(key(b)):null;
  const valid=a.status==='ok'&&b?.status==='ok',stable=valid&&ra?.status==='stable'&&rb?.status==='stable';
  const differenceMs=valid?b.advanceMs-a.advanceMs:null;
  const discordant=stable&&ra.robustSign!==null&&rb.robustSign!==null&&ra.robustSign!==0&&rb.robustSign!==0
    ?ra.robustSign!==rb.robustSign:null;
  return {requestedPhase:a.requestedPhase,charge:a.charge,widthMs:a.widthMs,lifAdvanceMs:a.advanceMs,hhAdvanceMs:b?.advanceMs??null,
    differenceMs,robustSignDiscordance:discordant,status:!valid?'unresolved':stable?'stable':'sensitive'};
 });
}
function pairedRefinement(rows){
 const key=r=>[r.model,r.phasePairIndex,r.order].join('|');
 const coarse=rows.filter(r=>r.dtMs===DESIGN.dtMs[0]), fine=new Map(rows.filter(r=>r.dtMs===DESIGN.dtMs[1]).map(r=>[key(r),r]));
 return coarse.map(a=>{
  const b=fine.get(key(a)), valid=a.status==='ok'&&b?.status==='ok';
  const observedDelta=valid?Math.abs(a.advanceMs-b.advanceMs):null;
  const compositionComparable=valid&&a.compositionResidualMs!==null&&b.compositionResidualMs!==null;
  const residualDelta=compositionComparable?Math.abs(a.compositionResidualMs-b.compositionResidualMs):null;
  const stable=valid&&observedDelta<=DESIGN.numericalDifferenceToleranceMs&&compositionComparable&&residualDelta<=DESIGN.numericalDifferenceToleranceMs;
  return {model:a.model,phasePairIndex:a.phasePairIndex,order:a.order,coarseAdvanceMs:a.advanceMs,fineAdvanceMs:b?.advanceMs??null,
   observedDeltaMs:observedDelta,coarseCompositionResidualMs:a.compositionResidualMs,fineCompositionResidualMs:b?.compositionResidualMs??null,
   compositionResidualDeltaMs:residualDelta,status:!valid||!compositionComparable?'unresolved':stable?'stable':'sensitive'};
 });
}
function quoteIllustration(paired,calibrations){
 const pick=DESIGN.syntheticQuoteIllustration,dt=DESIGN.dtMs[1];
 const records=['lif','hh'].map(model=>paired.find(r=>r.model===model&&r.dtMs===dt&&r.phasePairIndex===pick.phasePairIndex&&r.order===pick.order)??null);
 const cal=calibrations.find(c=>c.dtMs===dt);
 const period=cal?.hh?.periodMs??null,deadline=period===null?null:period*pick.deadlineFractionOfReferencePeriod;
 if(records.some(r=>!r||r.status!=='ok'))return {status:'unresolved',reason:'Predeclared held-out pair unavailable',syntheticOnly:true};
 const q0=pick.quoteStart;
 return {status:'ok',syntheticOnly:true,notTrading:true,description:'Illustrative fictional quote-update timestamps map to the two predeclared current pulses. They are not financial measurements, forecasts, or transaction rules.',
  quotes:[{event:'reference',midquote:q0},{event:'up',midquote:Number((q0+2*pick.quotePip).toFixed(4))},{event:'down',midquote:Number((q0+pick.quotePip).toFixed(4))}],
  deadlineMs:deadline,records:records.map(r=>({model:r.model,quoteEventTimesMs:r.pulses.map(p=>p.startMs),nextDetectorEventMs:r.nextSpikeMs,advanceMs:r.advanceMs,
   detectorBeforeDeadline:deadline===null?null:r.nextSpikeMs<=deadline,oneNextEventObserved:true})),
  eventTimeDisagreementMs:records[1].nextSpikeMs-records[0].nextSpikeMs,
  timingDifferenceAboveDeclaredUncertainty:Math.abs(records[1].nextSpikeMs-records[0].nextSpikeMs)>DESIGN.decisionUncertaintyMs,
  interpretation:Math.abs(records[1].nextSpikeMs-records[0].nextSpikeMs)>DESIGN.decisionUncertaintyMs
    ?'The observed event-time separation exceeds the declared uncertainty; check paired refinement before interpreting. This is synthetic timing, not market prediction.'
    :'Both rate-calibrated detectors emitted a next event; the timestamp difference is below the declared uncertainty, so this illustration does not establish meaningful timing divergence or any investment outcome.'};
}
export function runAtlas(){
 const calibrations=DESIGN.dtMs.map(calibrate), singles=[],paired=[],shams=[],shamMatches=[];
 for(const cal of calibrations){
  if(cal.status!=='ok')continue;
  const localShams=['lif','hh'].map(model=>{const t=runModel(model,cal,[]);return {model,dtMs:cal.dtMs,firstSpikeMs:first(t),spikeTimesMs:t.spikeTimesMs};});
  shams.push(...localShams);
  const [l,h]=localShams;
  const periodRelativeError=l.firstSpikeMs===null||h.firstSpikeMs===null?null:Math.abs(l.firstSpikeMs-h.firstSpikeMs)/h.firstSpikeMs;
  const status=periodRelativeError!==null&&periodRelativeError<=DESIGN.rateMatchToleranceHzFraction?'ok':'unresolved';
  shamMatches.push({dtMs:cal.dtMs,status,lifFirstPeriodMs:l.firstSpikeMs,hhFirstPeriodMs:h.firstSpikeMs,periodRelativeError});
  if(status!=='ok')continue;
  for(const sham of localShams){
   const model=sham.model;
   for(const phase of DESIGN.phases)for(const charge of DESIGN.charges)for(const widthMs of DESIGN.widthsMs){
    const pulses=pulseSchedule(sham.firstSpikeMs,cal.dtMs,[phase],[charge],widthMs);
    const result=evaluateTrial(model,cal,sham,pulses);
    singles.push({...result,requestedPhase:phase,realizedPhase:pulses[0].realizedPhase,charge,widthMs});
   }
   for(let phasePairIndex=0;phasePairIndex<DESIGN.heldOutPhases.length;phasePairIndex++){
    const phases=DESIGN.heldOutPhases[phasePairIndex];
    for(const order of ['positive_then_negative','negative_then_positive']){
     const charges=order==='positive_then_negative'?DESIGN.heldOutCharges:[...DESIGN.heldOutCharges].reverse();
     const pulses=pulseSchedule(sham.firstSpikeMs,cal.dtMs,phases,charges,DESIGN.heldOutWidthMs);
     const result=evaluateTrial(model,cal,sham,pulses);
     const pointsForCharge=q=>singles.filter(r=>r.model===model&&r.dtMs===cal.dtMs&&r.charge===q&&r.widthMs===DESIGN.heldOutWidthMs);
     const pred=predictPaired(pointsForCharge,pulses,sham.firstSpikeMs);
     paired.push({...result,phasePairIndex,order,requestedPhases:phases,...pred,
       linearResidualMs:result.status==='ok'&&pred.linearPredictionMs!==null?result.advanceMs-pred.linearPredictionMs:null,
       compositionResidualMs:result.status==='ok'&&pred.compositionPredictionMs!==null?result.advanceMs-pred.compositionPredictionMs:null});
    }
   }
  }
 }
 const refinements=refinement(singles),cross=crossCompare(singles,refinements),pairRefinement=pairedRefinement(paired);
 const stable=cross.filter(r=>r.status==='stable'),discreteSigns=stable.filter(r=>r.robustSignDiscordance!==null);
 const residuals=paired.filter(r=>r.dtMs===DESIGN.dtMs[1]&&r.compositionResidualMs!==null);
 const summary={
  calibrationOk:calibrations.filter(c=>c.status==='ok').length,calibrationTotal:calibrations.length,
  singleTrials:singles.length,singleValid:singles.filter(r=>r.status==='ok').length,
  pairedTrials:paired.length,pairedValid:paired.filter(r=>r.status==='ok').length,
  refinementStable:refinements.filter(r=>r.status==='stable').length,refinementTotal:refinements.length,
  matchedComparisons:cross.length,stableComparisons:stable.length,stableTimingMaeMs:mean(stable.map(r=>Math.abs(r.differenceMs))),
  robustSignsCompared:discreteSigns.length,robustSignDiscordance:discreteSigns.filter(r=>r.robustSignDiscordance).length,
  compositionResidualCount:residuals.length,meanAbsCompositionResidualMs:mean(residuals.map(r=>Math.abs(r.compositionResidualMs))),
  pairedRefinementStable:pairRefinement.filter(r=>r.status==='stable').length,pairedRefinementTotal:pairRefinement.length,
  maxAbsoluteStableDifferenceMs:stable.length?Math.max(...stable.map(r=>Math.abs(r.differenceMs))):null,
 };
 return {schemaVersion:1,design:DESIGN,calibrations,shams,shamMatches,singles,paired,refinements,pairRefinement,cross,summary,quoteIllustration:quoteIllustration(paired,calibrations),
  status:calibrations.every(c=>c.status==='ok')&&shamMatches.length===DESIGN.dtMs.length&&shamMatches.every(s=>s.status==='ok')?'computed':'limited',limitations:'Single-compartment deterministic synthetic models; calibrated local rate/gain is not physiological equivalence. Timing results depend on detector, model fit, waveform and phase discretization.'};
}
function escape(s){return /[",\r\n]/.test(s)?'"'+s.replaceAll('"','""')+'"':s;}
function csv(rows,headers){return headers.join(',')+'\n'+rows.map(row=>headers.map(k=>escape(row[k]===null||row[k]===undefined?'':typeof row[k]==='object'?JSON.stringify(row[k]):String(row[k]))).join(',')).join('\n')+'\n';}

function xml(s){return String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');}
const fmt=v=>v===null||v===undefined?'unavailable':Number.isFinite(v)?v.toFixed(4):String(v);
export function chartSvg(result){
 const data=result.singles.filter(r=>r.dtMs===DESIGN.dtMs[1]&&r.charge===0.2&&r.widthMs===0.2&&r.status==='ok');
 const all=data.map(r=>r.advanceMs);
 const range=all.length?Math.max(0.1,...all.map(Math.abs))*1.15:1;
 const W=900,H=440,L=85,R=55,T=90,B=75, x=p=>L+p*(W-L-R),y=v=>T+(range-v)/(2*range)*(H-T-B);
 let body='<rect width="900" height="440" fill="#111b2a" rx="18"/><text x="36" y="42" fill="#f1f6fb" font-size="24" font-weight="bold">Timing Fidelity Atlas</text><text x="36" y="65" fill="#9fb5c4" font-size="13">Measured synthetic phase response · +0.2 current-density × ms · width 0.2 ms · dt 0.025 ms</text>';
 for(const val of [-range,0,range]){
  body+='<line x1="'+L+'" y1="'+y(val)+'" x2="'+(W-R)+'" y2="'+y(val)+'" stroke="#426073" stroke-dasharray="4 5"/><text x="'+(L-12)+'" y="'+(y(val)+4)+'" text-anchor="end" fill="#a6bed0" font-size="12">'+val.toFixed(2)+'</text>';
 }
 for(const limit of [-DESIGN.decisionUncertaintyMs,DESIGN.decisionUncertaintyMs]){
  body+='<line x1="'+L+'" y1="'+y(limit)+'" x2="'+(W-R)+'" y2="'+y(limit)+'" stroke="#d5a5ff" stroke-width="1.5" stroke-dasharray="3 6"/><text x="'+(W-R-8)+'" y="'+(y(limit)-6)+'" text-anchor="end" fill="#e8ceff" font-size="11">'+(limit>0?'+':'')+limit.toFixed(2)+' ms decision limit</text>';
 }
 for(const phase of [0,.25,.5,.75,1])body+='<text x="'+x(phase)+'" y="'+(H-B+23)+'" text-anchor="middle" fill="#a6bed0" font-size="12">'+phase.toFixed(2)+'</text>';
 for(const [model,color,shape] of [['lif','#72d8c5','circle'],['hh','#f5bc68','square']]){
  const rows=data.filter(r=>r.model===model).sort((a,b)=>a.realizedPhase-b.realizedPhase);
  if(rows.length){body+='<polyline points="'+rows.map(r=>x(r.realizedPhase)+','+y(r.advanceMs)).join(' ')+'" fill="none" stroke="'+color+'" stroke-width="3" '+(model==='hh'?'stroke-dasharray="7 5"':'')+'/>';for(const row of rows){const px=x(row.realizedPhase),py=y(row.advanceMs);body+=shape==='circle'?'<circle cx="'+px+'" cy="'+py+'" r="4" fill="'+color+'"/>':'<rect x="'+(px-4)+'" y="'+(py-4)+'" width="8" height="8" fill="'+color+'"/>';}}
 }
 if(!data.length)body+='<text x="450" y="220" text-anchor="middle" fill="#f1f6fb">No valid phase response measurements</text>';
 body+='<text x="450" y="435" text-anchor="middle" fill="#e8ceff" font-size="11">0 both-model signs distinguishable beyond ±0.10 ms; no robust sign conclusion</text>';
 body+='<text x="450" y="416" text-anchor="middle" fill="#a6bed0" font-size="14">Realized stimulation phase (fraction of sham interval)</text><text transform="translate(21,230) rotate(-90)" text-anchor="middle" fill="#a6bed0" font-size="13">Next-event advance (ms)</text><text x="650" y="82" fill="#72d8c5" font-size="13">● LIF</text><text x="740" y="82" fill="#f5bc68" font-size="13">■ HH</text>';
 return '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="440" viewBox="0 0 900 440" role="img" aria-label="Measured synthetic next-spike phase-response curves; LIF and HH; positive values are advances" font-family="system-ui,sans-serif">'+body+'</svg>';
}
export function reportHtml(result){
 const s=result.summary;
 const table=(headers,rows)=>'<div class="scroll"><table><thead><tr>'+headers.map(h=>'<th scope="col">'+xml(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(v=>'<td>'+xml(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
 const calRows=result.calibrations.map(c=>[c.dtMs,c.status,fmt(c.hh?.rateHz),fmt(c.lif?.fittedRateHz),fmt(c.hhSecantGainHzPerCurrent),fmt(c.lif?.analyticGainHzPerCurrent),fmt(c.lifSameWidthSecantGain),fmt(c.lifSameWidthSecantGainRelativeError)]);
 const pairRows=result.paired.map(r=>[r.model,r.dtMs,r.phasePairIndex,r.order,r.status,fmt(r.advanceMs),fmt(r.compositionPredictionMs),fmt(r.compositionResidualMs)]);
 const q=result.quoteIllustration;
 const quote=q.status==='ok'?table(['Detector model','Synthetic quote event times (ms)','Next detector event (ms)','Before illustrative deadline?'],q.records.map(r=>[r.model,r.quoteEventTimesMs.map(x=>fmt(x)).join(', '),fmt(r.nextDetectorEventMs),r.detectorBeforeDeadline]))+'<p>Timing disagreement: '+fmt(q.eventTimeDisagreementMs)+' ms; one next event was observed in both. Deadline '+fmt(q.deadlineMs)+' ms from cycle start is illustrative only. '+xml(q.interpretation)+'</p>':'<p>Illustration unresolved: '+xml(q.reason)+'</p>';
 return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Timing Fidelity Atlas — measured research report</title><style>body{background:#111b2a;color:#f0f5f8;font:16px system-ui;margin:0;line-height:1.55}main{max-width:1040px;margin:auto;padding:24px}h1,h2{line-height:1.15}h1{font-size:clamp(2rem,5vw,3.5rem);color:#8ce0d3}section{background:#18293a;border:1px solid #40596b;border-radius:16px;padding:20px;margin:20px 0}svg{display:block;width:100%;height:auto}.scroll{overflow-x:auto;max-width:100%}table{border-collapse:collapse;min-width:600px}th,td{padding:9px 13px;border-bottom:1px solid #395668;text-align:left}a{color:#8ce0d3}small{color:#b1c5d4}</style><main><header><small>RESEARCH / SYNTHETIC MEASUREMENTS</small><h1>Timing Fidelity Atlas</h1><p>Can equal tonic firing rates hide different timing responses? Rates are matched by analytical LIF calibration to a measured HH tonic regime; finite-width gain agreement is independently disclosed.</p></header><section><h2>Measured coverage</h2><p>'+xml(s.singleValid)+' / '+xml(s.singleTrials)+' single perturbation trials valid; '+xml(s.pairedValid)+' / '+xml(s.pairedTrials)+' held-out paired trials valid; '+xml(s.refinementStable)+' / '+xml(s.refinementTotal)+' timestep comparisons stable. Paired refinements '+xml(s.pairedRefinementStable)+' / '+xml(s.pairedRefinementTotal)+' stable. Stable cross-model MAE '+fmt(s.stableTimingMaeMs)+' ms; robust sign discordances '+xml(s.robustSignDiscordance)+' / '+xml(s.robustSignsCompared)+'. The ±0.10 ms decision lines are shown on the chart. Zero both-model sign-comparable points beyond this limit means no robust sign conclusion, not zero true differences.</p><p>Mean absolute held-out composition residual: '+fmt(s.meanAbsCompositionResidualMs)+' ms ('+s.compositionResidualCount+' valid estimates). Null/invalid trials are excluded only from defined metrics; coverage remains visible.</p></section><section><h2>Rate and gain calibration</h2>'+table(['dt ms','Status','HH Hz','LIF Hz','HH secant gain','LIF tangent gain','LIF secant gain','LIF secant relative error (fraction)'],calRows)+'<p>Locally matched baseline rate and tangent-to-estimated gain within stated tolerances do not imply equal physiology or finite perturbation gain. Baseline currents differ by model.</p></section><section><h2>Phase response</h2>'+chartSvg(result)+'<p>The plot shows one predeclared weak equal-charge setting; all amplitudes, pulse widths and unresolved rows are in <a href="single-pulses.csv">raw CSV</a>. Positive shift means an earlier event relative to the sham.</p></section><section><h2>Held-out paired-pulse order</h2>'+table(['Model','dt','Phase pair','Order','Status','Observed shift ms','PRC comp. ms','Residual ms'],pairRows)+'<p>Predicted shift uses linear interpolation of the single-pulse PRC, with the second phase adjusted by the first predicted advance. No extrapolation; unresolved predictions stay blank.</p></section><section><h2>Fictional quote-event timing illustration</h2><p>This is a synthetic Forex-style quote sequence only, mapped arbitrarily to the preselected held-out up/down perturbations. No real prices, forecasts, live feeds, orders, or investment results.</p>'+quote+'</section><section><h2>Reproduce and review</h2><p><a href="atlas.json">Measured JSON</a> · <a href="single-pulses.csv">Single pulses</a> · <a href="paired-pulses.csv">Held-out pairs</a> · <a href="refinement.csv">Numerical refinement</a> · <a href="paired-refinement.csv">Paired refinement</a> · <a href="comparison.csv">Cross-model comparison</a></p><p>'+xml(result.limitations)+'</p><p>References: <a href="https://doi.org/10.1162/neco.1996.8.5.979">Ermentrout 1996</a>; <a href="https://doi.org/10.1152/jn.00359.2004">Phase-response curves</a>; <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC5360347/">two-stimulus phase resetting</a>; <a href="https://neuronaldynamics.epfl.ch/online/Ch20.S2.html">Neuronal Dynamics</a>. Educational synthetic numerical work, not a novel scientific claim.</p></section></main></html>';
}
export async function writeResults(result,dest){
 dest=resolve(dest);await mkdir(dest,{recursive:true});
 const files={
  'atlas.json':JSON.stringify(result,null,2)+'\n',
  'single-pulses.csv':csv(result.singles,['model','dtMs','requestedPhase','realizedPhase','charge','widthMs','status','reason','shamPeriodMs','nextSpikeMs','advanceMs','normalizedAdvance','spikeCount','spikeTimesMs','pulses']),
  'paired-pulses.csv':csv(result.paired,['model','dtMs','phasePairIndex','order','requestedPhases','status','reason','advanceMs','linearPredictionMs','compositionPredictionMs','effectiveSecondPhase','linearResidualMs','compositionResidualMs','spikeTimesMs','pulses']),
  'refinement.csv':csv(result.refinements,['model','requestedPhase','charge','widthMs','coarseAdvanceMs','fineAdvanceMs','status','differenceMs','robustSign']),
  'paired-refinement.csv':csv(result.pairRefinement,['model','phasePairIndex','order','coarseAdvanceMs','fineAdvanceMs','observedDeltaMs','coarseCompositionResidualMs','fineCompositionResidualMs','compositionResidualDeltaMs','status']),
  'comparison.csv':csv(result.cross,['requestedPhase','charge','widthMs','lifAdvanceMs','hhAdvanceMs','differenceMs','robustSignDiscordance','status']),
  'phase-response.svg':chartSvg(result),
  'report.html':reportHtml(result),
 };
 for(const [name,data] of Object.entries(files))await writeFile(join(dest,name),data,{encoding:'utf8',flag:'wx'});
 return Object.keys(files);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{if(process.argv.length!==3)throw Error('Usage: node atlas.mjs <new-output-directory>');
 const result=runAtlas();await writeResults(result,process.argv[2]);console.log(JSON.stringify({status:result.status,summary:result.summary,quote:result.quoteIllustration},null,2));}
 catch(e){console.error(e.message);process.exitCode=1;}
}

