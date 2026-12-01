export function rollViewport(timeMs,durationMs,width) {
  const duration=Math.max(1,durationMs||1);
  const progress=Math.max(0,Math.min(1,timeMs/duration));
  const span=Math.min(duration,Math.max(6000,Math.min(20000,(width-58)/70*1000)));
  return {progress,span,start:(duration-span)*progress};
}
