import { createRoot } from 'react-dom/client';
import { FluentProvider } from '@fluentui/react-components';
import { ResultsDashboard } from './ResultsDashboard';
import { appTheme } from '../../theme/theme';
import '../../theme/global.css';
import { officeReady } from '../../office/host';

officeReady().then(() => {
  createRoot(document.getElementById('root')!).render(
    <FluentProvider theme={appTheme} style={{ minHeight: '100vh' }}>
      <ResultsDashboard />
    </FluentProvider>,
  );
});
