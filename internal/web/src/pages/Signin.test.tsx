import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AppTheme from '../theme/AppTheme';
import slocation from '../slocation';
import Signin from './Signin';

const { signInMock, signInWithNostrMock, signInWithNsecMock } = vi.hoisted(() => ({
  signInMock: vi.fn(),
  signInWithNostrMock: vi.fn(),
  signInWithNsecMock: vi.fn()
}));

vi.mock('../partials/core', () => ({
  SignIn: signInMock,
  SignInWithNostr: signInWithNostrMock,
  SignInWithNsec: signInWithNsecMock
}));

describe('Signin page', () => {
  beforeEach(() => {
    signInMock.mockReset();
    signInWithNostrMock.mockReset();
    signInWithNsecMock.mockReset();
    slocation.replace('/');
    sessionStorage.clear();
  });

  it('shows inline validation for empty fields and does not call the API', async () => {
    render(
      <AppTheme>
        <Signin />
      </AppTheme>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('Username is required.')).toBeTruthy();
    expect(screen.getByText('Password is required.')).toBeTruthy();
    expect(signInMock).not.toHaveBeenCalled();
  });

  it('shows the server error and re-enables the button', async () => {
    signInMock.mockRejectedValue(new Error('Invalid username or password'));
    render(
      <AppTheme>
        <Signin />
      </AppTheme>
    );
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'adminuser' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'wrongpassword' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('Invalid username or password')).toBeTruthy();
    await waitFor(() => {
      expect((screen.getByRole('button', { name: 'Sign in' }) as HTMLButtonElement).disabled).toBe(false);
    });
  });

  it('signs in and redirects to the preserved route', async () => {
    signInMock.mockResolvedValue(undefined);
    sessionStorage.setItem('exa_redirect', '/torrents');
    render(
      <AppTheme>
        <Signin />
      </AppTheme>
    );
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'adminuser' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'supersecret' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => {
      expect(signInMock).toHaveBeenCalledWith('adminuser', 'supersecret');
      expect(window.location.pathname).toBe('/torrents');
    });
    expect(sessionStorage.getItem('exa_redirect')).toBeNull();
  });

  it('signs in with Nostr and redirects to the preserved route', async () => {
    signInWithNostrMock.mockResolvedValue(undefined);
    sessionStorage.setItem('exa_redirect', '/stats');
    render(
      <AppTheme>
        <Signin />
      </AppTheme>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with Nostr' }));

    await waitFor(() => {
      expect(signInWithNostrMock).toHaveBeenCalled();
      expect(window.location.pathname).toBe('/stats');
    });
    expect(sessionStorage.getItem('exa_redirect')).toBeNull();
  });

  it('requires an nsec and signs in through the nsec form', async () => {
    signInWithNsecMock.mockResolvedValue(undefined);
    render(
      <AppTheme>
        <Signin />
      </AppTheme>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with nsec' }));
    expect(await screen.findByText('Nostr secret key is required.')).toBeTruthy();
    expect(signInWithNsecMock).not.toHaveBeenCalled();

    const nsec = 'nsec1examplekey';
    fireEvent.change(screen.getByLabelText('Nostr secret key (nsec)'), { target: { value: nsec } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with nsec' }));

    await waitFor(() => {
      expect(signInWithNsecMock).toHaveBeenCalledWith(nsec);
      expect(window.location.pathname).toBe('/');
    });
  });
});
