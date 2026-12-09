import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { BrowserRouter, Link, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { useSectionHistory } from '../../hooks/useSectionHistory';
import { PageBackButton, SectionBackProvider } from './PageBackButton';

function Where(): JSX.Element {
  const { pathname } = useLocation();
  return <span data-testid="where">{pathname}</span>;
}

/** A module page with a section (a tab) the Back button should step out of first. */
function FundsLike(): JSX.Element {
  const [view, setView] = useState('overall');
  useSectionHistory({ view }, (s) => setView(s.view));
  return (
    <div>
      <span data-testid="view">{view}</span>
      <button type="button" onClick={() => setView('project')}>Project-wise</button>
    </div>
  );
}

function App(): JSX.Element {
  return (
    <SectionBackProvider>
      <PageBackButton />
      <Where />
      <Link to="/funds-uc">to funds</Link>
      <Link to="/projects/p-1">to project</Link>
      <Routes>
        <Route path="/" element={<p>overview</p>} />
        <Route path="/projects" element={<p>projects</p>} />
        <Route path="/projects/:id" element={<p>project</p>} />
        <Route path="/funds-uc" element={<FundsLike />} />
      </Routes>
    </SectionBackProvider>
  );
}

const start = (path: string): void => {
  window.history.replaceState(null, '', path);
  render(
    <BrowserRouter>
      <App />
    </BrowserRouter>,
  );
};

const back = async (): Promise<void> => {
  fireEvent.click(screen.getByTestId('page-back'));
  // navigate(-1) completes on the popstate event jsdom fires asynchronously.
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
};

afterEach(() => {
  window.history.replaceState(null, '', '/');
});

describe('PageBackButton', () => {
  it('steps out of the page\'s sections before leaving the page', async () => {
    start('/');
    fireEvent.click(screen.getByText('to funds'));
    fireEvent.click(screen.getByText('Project-wise'));
    expect(screen.getByTestId('view').textContent).toBe('project');

    await back();
    expect(screen.getByTestId('where').textContent).toBe('/funds-uc');
    expect(screen.getByTestId('view').textContent).toBe('overall');

    await back();
    expect(screen.getByTestId('where').textContent).toBe('/');
  });

  it('goes to the previous page of the visit', async () => {
    start('/funds-uc');
    fireEvent.click(screen.getByText('to project'));
    expect(screen.getByTestId('where').textContent).toBe('/projects/p-1');
    await back();
    expect(screen.getByTestId('where').textContent).toBe('/funds-uc');
  });

  it('goes to the parent page when the visit started here', async () => {
    start('/projects/p-1');
    await back();
    expect(screen.getByTestId('where').textContent).toBe('/projects');
  });

  it('goes to Overview from a top-level page opened directly', async () => {
    start('/funds-uc');
    await back();
    expect(screen.getByTestId('where').textContent).toBe('/');
  });
});
