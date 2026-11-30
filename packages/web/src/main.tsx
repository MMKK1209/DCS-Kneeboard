import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/efb.css';
import './styles/tablet-chassis.css';
import { App } from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
