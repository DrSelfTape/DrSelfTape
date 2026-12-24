import { useState } from 'react';
import { dialogueWords } from '../../../utils/wordTiming';
import { spokenText } from '../../../utils/scriptParse';

/** `spokenWord` is the word the reader is on; leave it out for any other line. */
export default function ReaderDialogue({ text, hidden = false, showDirections = true, speakDirections = false, spokenWord = -1 }) {
  const [revealed, setRevealed] = useState(false);
  if (hidden && !revealed) return <button type="button" className="min-h-[44px] px-3 border rounded-lg text-sm" onClick={() => setRevealed(true)}>Reveal my line</button>;
  if (spokenWord >= 0) {
    return dialogueWords(text, { speakDirections, showDirections }).map((piece, i) => (
      piece.word === spokenWord ? <mark key={i} className="studio-word">{piece.text}</mark> : piece.text
    ));
  }
  return <>{showDirections ? text : spokenText(text || '')}{hidden && <button type="button" className="block min-h-[44px] text-sm underline" onClick={() => setRevealed(false)}>Hide my line</button>}</>;
}
