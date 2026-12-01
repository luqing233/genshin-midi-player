export function beginAudioSeek(audio) {
  const wasPlaying=!audio.paused&&!audio.ended;
  const source=audio.currentSrc;
  audio.pause();
  return async function finish() {
    if(audio.currentSrc!==source)return;
    if(wasPlaying&&!audio.ended)await audio.play();
    else audio.pause();
  };
}
