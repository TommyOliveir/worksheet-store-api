import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateSchoolDto } from './create-school.dto';
import { RegisterSchoolDto } from '../../auth/dto/register-school.dto';
import { GoogleSchoolDto } from '../../auth/dto/google-school.dto';

async function errorsFor<T extends object>(
  cls: new () => T,
  body: Record<string, unknown>,
): Promise<string[]> {
  const errors = await validate(plainToInstance(cls, body), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return errors.map((error) => error.property);
}

describe('CreateSchoolDto', () => {
  it('should accept a self-serve plan and trim the name', async () => {
    const dto = plainToInstance(CreateSchoolDto, {
      name: '  Hillside Primary  ',
      plan: 'SMALL',
    });

    expect(await validate(dto)).toEqual([]);
    expect(dto.name).toBe('Hillside Primary');
  });

  it.each([
    ['the custom plan', { name: 'Hillside', plan: 'CUSTOM' }, 'plan'],
    ['an unknown plan', { name: 'Hillside', plan: 'FREE' }, 'plan'],
    ['a blank name', { name: '   ', plan: 'SMALL' }, 'name'],
    ['a name too long', { name: 'x'.repeat(121), plan: 'SMALL' }, 'name'],
  ])('should reject %s', async (_label, body, property) => {
    expect(await errorsFor(CreateSchoolDto, body)).toEqual([property]);
  });
});

describe('RegisterSchoolDto', () => {
  const account = {
    email: 'head@school.example',
    password: 'secret-password',
    fullName: 'Head Teacher',
  };

  it('should require the school details', async () => {
    expect(await errorsFor(RegisterSchoolDto, account)).toEqual(['school']);
  });

  it('should validate the nested school', async () => {
    expect(
      await errorsFor(RegisterSchoolDto, {
        ...account,
        school: { name: 'Hillside', plan: 'CUSTOM' },
      }),
    ).toEqual(['school']);
  });

  it('should not accept a role from the request', async () => {
    expect(
      await errorsFor(RegisterSchoolDto, {
        ...account,
        role: 'ADMIN',
        school: { name: 'Hillside', plan: 'SMALL' },
      }),
    ).toEqual(['role']);
  });
});

describe('GoogleSchoolDto', () => {
  it('should accept a credential with a valid school', async () => {
    expect(
      await errorsFor(GoogleSchoolDto, {
        credential: 'google-id-token',
        school: { name: 'Hillside', plan: 'LARGE' },
      }),
    ).toEqual([]);
  });

  it.each([
    ['no school', { credential: 'google-id-token' }, ['school']],
    [
      'the custom plan',
      { credential: 'google-id-token', school: { name: 'H', plan: 'CUSTOM' } },
      ['school'],
    ],
    [
      'no credential',
      { school: { name: 'Hillside', plan: 'SMALL' } },
      ['credential'],
    ],
  ])('should reject %s', async (_label, body, properties) => {
    expect(await errorsFor(GoogleSchoolDto, body)).toEqual(properties);
  });
});
