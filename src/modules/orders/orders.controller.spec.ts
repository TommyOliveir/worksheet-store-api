import { describe, expect, it, vi } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { StripeService } from '../stripe/stripe.service';
import { AuthenticatedUser } from '../auth/strategies/jwt.strategy';

function setup() {
  const ordersService = {
    createPendingOrder: vi
      .fn()
      .mockResolvedValue({ id: 'order-1', totalAmount: '4.50' }),
  };
  const stripeService = {
    createCheckoutSession: vi
      .fn()
      .mockResolvedValue({ url: 'https://checkout.stripe.test/s' }),
  };
  const controller = new OrdersController(
    ordersService as unknown as OrdersService,
    stripeService as unknown as StripeService,
  );
  return { controller, ordersService, stripeService };
}

function buyer(emailVerifiedAt: Date | null): AuthenticatedUser {
  return {
    id: 'user-1',
    email: 'a@example.com',
    googleId: null,
    emailVerifiedAt,
    deletedAt: null,
    fullName: 'A User',
    role: 'BUYER',
    createdAt: new Date(),
    updatedAt: new Date(),
    sessionId: 'session-1',
  };
}

describe('OrdersController.checkout', () => {
  it('should refuse checkout until the email is verified', async () => {
    const { controller, ordersService, stripeService } = setup();

    await expect(
      controller.checkout(buyer(null), ['worksheet-1']),
    ).rejects.toThrow(ForbiddenException);
    expect(ordersService.createPendingOrder).not.toHaveBeenCalled();
    expect(stripeService.createCheckoutSession).not.toHaveBeenCalled();
  });

  it('should start checkout for a verified buyer', async () => {
    const { controller } = setup();

    await expect(
      controller.checkout(buyer(new Date()), ['worksheet-1']),
    ).resolves.toEqual({ url: 'https://checkout.stripe.test/s' });
  });
});
