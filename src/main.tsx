import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles/base.css';
import './styles/primitives.css';
import './styles/stage.css';
import './styles/app.css';
import './styles/workbench.css';

const Workbench = lazy(() => import('./workbench/Workbench').then(m => ({ default: m.Workbench })));

const params = new URLSearchParams(window.location.search);
const isWorkbench = params.get('workbench') === '1';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isWorkbench ? (
      <Suspense fallback={null}>
        <Workbench />
      </Suspense>
    ) : (
      <App />
    )}
  </StrictMode>,
);
