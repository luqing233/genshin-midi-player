// The rendered media clock remains unchanged; playbackRate controls wall time.
// Keep view.speed as the original render speed for source-time/seek conversion.
export function setAudioSpeed(audio, requestedSpeed, renderedSpeed) {
  audio.preservesPitch = true;
  audio.playbackRate = requestedSpeed / renderedSpeed;
}
