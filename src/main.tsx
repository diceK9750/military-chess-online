import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './style.css';
import './cpu.css';
import './save.css';
import './mobile.css';
import './rule-reference.css';
import './battlefield3d/battlefield.css';
import './diorama.css';
import './tactical/tactical.css';

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
