// Sample-domain attack / crossfaded sustain loop / measured release.
export function renderWindVoice(sample,holdFrames) {
  const {onset,loopStart,loopEnd,release,releaseEnd,crossfadeFrames}=sample;
  const hold=Math.max(1,Math.round(holdFrames));
  const fade=Math.min(crossfadeFrames,Math.floor((loopEnd-loopStart)/4));
  const firstLoop=loopEnd-fade-onset,period=loopEnd-loopStart-fade;
  if(!(period>fade&&onset<loopStart&&loopEnd<release&&release<releaseEnd))throw Error('Invalid wind sample regions');
  const tail=releaseEnd-release;
  return sample.channels.map(source=>{
    const out=new Float32Array(hold+tail);
    const sustain=i=>{
      if(i<firstLoop)return source[onset+i]??0;
      const phase=(i-firstLoop)%period;
      if(phase<fade){const a=phase/fade;return source[loopEnd-fade+phase]*(1-a)+source[loopStart+phase]*a;}
      return source[loopStart+phase];
    };
    for(let i=0;i<hold;i++)out[i]=sustain(i);
    // Short attacks have not yet reached steady level: avoid a loud release swell.
    let energy=0,reference=0;const window=Math.min(hold,fade);
    for(let i=0;i<window;i++){energy+=out[hold-window+i]**2;reference+=source[release+i]**2;}
    const tailGain=hold<loopStart-onset?Math.min(1,Math.sqrt(energy/Math.max(reference,1e-12))):1;
    for(let i=0;i<tail;i++) {
      const a=Math.min(1,i/Math.max(1,Math.min(fade,tail)));
      out[hold+i]=(sustain(hold+i)*(1-a)+source[release+i]*tailGain*a)*Math.min(1,(tail-i)/240);
    }
    return out;
  });
}
