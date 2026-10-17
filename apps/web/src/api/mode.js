export const DATA_MODE = import.meta.env?.VITE_DATA_MODE ?? 'API';
if (!['API', 'DEMO'].includes(DATA_MODE)) throw new Error('VITE_DATA_MODE must be API or DEMO');
export const isApiMode = () => DATA_MODE === 'API';
