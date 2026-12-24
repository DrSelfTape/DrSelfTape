import axios from '../../../redux/http';
import endPoints from '../../../redux/constant';
import { createDirectionLoader } from '../../../utils/lineDelivery';

export const DIRECTIONS_ENABLED = import.meta.env?.VITE_READER_DIRECTIONS === 'true';

const load = createDirectionLoader(async (lines) => {
  const { data } = await axios.post(endPoints.sceneDirections, { lines }, { timeout: 15000 });
  return data?.data?.directions;
});

/** One direction per line ('' for none). Never rejects. */
export const sceneDirections = (lines) => (
  DIRECTIONS_ENABLED ? load(lines) : Promise.resolve([])
);
