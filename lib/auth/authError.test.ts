import { describe, expect, it } from 'vitest';
import { isRateLimitError, mapAuthErrorMessage, RATE_LIMIT_MESSAGE } from './authError';

describe('mapAuthErrorMessage — рейт-лимит Supabase', () => {
  it('HTTP 429 маппится в сообщение о слишком частых попытках', () => {
    expect(mapAuthErrorMessage({ status: 429, message: 'Too many requests' })).toBe(RATE_LIMIT_MESSAGE);
  });

  it('«rate limit» в message без статуса тоже распознаётся', () => {
    expect(mapAuthErrorMessage({ message: 'email rate limit exceeded' })).toBe(RATE_LIMIT_MESSAGE);
    expect(mapAuthErrorMessage({ message: 'Request rate-limit reached, try again later' })).toBe(RATE_LIMIT_MESSAGE);
  });

  it('«too many requests» в любом регистре распознаётся', () => {
    expect(mapAuthErrorMessage({ message: 'Too Many Requests' })).toBe(RATE_LIMIT_MESSAGE);
    expect(mapAuthErrorMessage({ status: 400, message: '429 Too Many Requests' })).toBe(RATE_LIMIT_MESSAGE);
  });

  it('коды over_*_rate_limit распознаются даже при нестандартном тексте', () => {
    expect(mapAuthErrorMessage({ code: 'over_email_send_rate_limit', message: 'Slow down' })).toBe(RATE_LIMIT_MESSAGE);
    expect(mapAuthErrorMessage({ code: 'over_request_rate_limit', message: 'Slow down' })).toBe(RATE_LIMIT_MESSAGE);
  });

  it('неверный пароль (400 invalid_credentials) НЕ маскируется под рейт-лимит', () => {
    const error = { status: 400, code: 'invalid_credentials', message: 'Invalid login credentials' };
    expect(isRateLimitError(error)).toBe(false);
    expect(mapAuthErrorMessage(error)).toBe('Invalid login credentials');
  });

  it('пустая ошибка возвращает fallback', () => {
    expect(mapAuthErrorMessage(null, 'Не удалось войти.')).toBe('Не удалось войти.');
    expect(mapAuthErrorMessage({ message: '   ' }, 'Не удалось войти.')).toBe('Не удалось войти.');
  });
});
