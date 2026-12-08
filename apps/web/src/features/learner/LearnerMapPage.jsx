import { useLayoutEffect } from 'react';
import LearnerSearch from './LearnerSearch.jsx';

export default function LearnerMapPage() {
  useLayoutEffect(() => { window.scrollTo({ top: 0, behavior: 'instant' }); }, []);
  return <LearnerSearch mapView />;
}
