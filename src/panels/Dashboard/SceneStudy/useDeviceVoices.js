import { useEffect, useState } from 'react';
import { localReaderVoices } from '../../../utils/basicReader';

/** The voices installed on this device. Browsers often list them a moment late. */
export default function useDeviceVoices() {
  const [voices, setVoices] = useState(() => localReaderVoices());
  useEffect(() => {
    const update = () => setVoices(localReaderVoices());
    window.speechSynthesis?.addEventListener?.('voiceschanged', update);
    update();
    return () => window.speechSynthesis?.removeEventListener?.('voiceschanged', update);
  }, []);
  return voices;
}
