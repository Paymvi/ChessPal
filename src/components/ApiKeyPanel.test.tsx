// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiKeyPanel } from './ApiKeyPanel';
import { loadApiKey } from '../lib/apiKey';

const KEY = 'sk-proj-abcdefghijklmnopqrstuvwxyz012345';

function health(tutor: 'ai' | 'engine-only') {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: true, tutor }))));
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe('OpenAI key control', () => {
  it('warns loudly when the server has no key and the player has none', async () => {
    health('engine-only');
    render(<ApiKeyPanel />);
    expect(await screen.findByRole('button', { name: /Add OpenAI API key here!/ })).toBeInTheDocument();
  });

  it('stays quiet when the server has its own key', async () => {
    health('ai');
    render(<ApiKeyPanel />);
    const button = await screen.findByRole('button', { name: /Add OpenAI API key here!/ });
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(button).not.toHaveClass('key-btn-warn');
  });

  it('saves a well-formed key to this browser only, shows it masked, and can remove it', async () => {
    health('engine-only');
    const user = userEvent.setup();
    render(<ApiKeyPanel />);
    await user.click(await screen.findByRole('button', { name: /Add OpenAI API key here!/ }));
    await user.type(screen.getByLabelText('OpenAI API key'), KEY);
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(loadApiKey()).toBe(KEY);
    const pill = screen.getByRole('button', { name: /Your OpenAI key: sk-proj-…2345/ });
    expect(pill).not.toHaveTextContent(KEY);

    await user.click(pill);
    await user.click(screen.getByRole('button', { name: 'Remove key' }));
    expect(loadApiKey()).toBeNull();
    await waitFor(() => expect(screen.getByRole('button', { name: /Add OpenAI API key here!/ })).toBeInTheDocument());
  });

  it('refuses text that is not an OpenAI key', async () => {
    health('engine-only');
    const user = userEvent.setup();
    render(<ApiKeyPanel />);
    await user.click(await screen.findByRole('button', { name: /Add OpenAI API key here!/ }));
    await user.type(screen.getByLabelText('OpenAI API key'), 'my password');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/start with “sk-”/);
    expect(loadApiKey()).toBeNull();
  });
});
