import { StrictMode, useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import Home from './page';
import './styles.css';

function Landing() {
  useLayoutEffect(() => {
    document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: 'instant' });
  }, []);

  return <Home />;
}

createRoot(document.getElementById('app')!).render(<StrictMode><Landing /></StrictMode>);
