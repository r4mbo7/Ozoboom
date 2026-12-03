declare global {
  interface Navigator {
    // What a page says of the sound it plays (Audio Session API), which Safari alone has.
    readonly audioSession?: { type: string };
  }
}

// The context heard on the machine. An iPhone plays a page's Web Audio as it rings, cut by the
// silent switch and at the ringer's volume, unless the page first calls it media.
export function openLiveContext(host: Pick<Navigator, 'audioSession'> = navigator): AudioContext {
  if (host.audioSession !== undefined) {
    host.audioSession.type = 'playback';
  }
  return new AudioContext();
}
