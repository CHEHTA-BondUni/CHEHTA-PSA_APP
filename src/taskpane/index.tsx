import { createRoot } from 'react-dom/client';
import { FluentProvider } from '@fluentui/react-components';
import { App } from './App';
import { bondDarkTheme, bondLightTheme, prefersDark } from '../theme/bondTheme';
import { officeReady } from '../office/host';

officeReady().then(() => {
  createRoot(document.getElementById('root')!).render(
    <FluentProvider theme={prefersDark() ? bondDarkTheme : bondLightTheme} style={{ minHeight: '100vh' }}>
      <App />
    </FluentProvider>,
  );
});
