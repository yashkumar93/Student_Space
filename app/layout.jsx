import '@fontsource-variable/dm-sans/wght.css';
import '@fontsource/hedvig-letters-serif/400.css';
import '@fontsource-variable/jetbrains-mono/wght.css';
import '../src/index.css';
import '../src/portal.css';
import '../src/classroom.css';

export const metadata = { title: 'Spaces', openGraph: { title: 'NIAT' } };

export default function RootLayout({ children }) {
  return <html lang="en" data-theme="light">
    <body><div id="root">{children}</div></body>
  </html>;
}
