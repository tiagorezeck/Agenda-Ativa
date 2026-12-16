import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { initAppVersionWatcher } from './services/appVersionService';

initAppVersionWatcher();

createRoot(document.getElementById('root')!).render(<App />);
