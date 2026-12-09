import { Body, Controller, Get, Param, Post } from "@nestjs/common";
import {
  guestCreateOrderSchema,
  guestFeedbackSchema,
  guestPaySchema,
  guestServiceRequestSchema,
} from "@platform/contracts";
import { GuestService } from "./guest.service";

/** Unauthenticated guest journey APIs (table QR only). */
@Controller("v1/public")
export class GuestController {
  constructor(private readonly guest: GuestService) {}

  @Post("table-orders")
  createOrder(@Body() body: unknown) {
    return this.guest.createOrder(guestCreateOrderSchema.parse(body));
  }

  @Get("table-orders/:guestOrderToken")
  getOrderStatus(@Param("guestOrderToken") guestOrderToken: string) {
    return this.guest.getOrderStatus(guestOrderToken);
  }

  @Post("table-orders/pay")
  pay(@Body() body: unknown) {
    return this.guest.pay(guestPaySchema.parse(body));
  }

  @Post("service-requests")
  createServiceRequest(@Body() body: unknown) {
    return this.guest.createServiceRequest(guestServiceRequestSchema.parse(body));
  }

  @Post("feedback")
  submitFeedback(@Body() body: unknown) {
    return this.guest.submitFeedback(guestFeedbackSchema.parse(body));
  }
}
