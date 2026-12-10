import { Body, Controller, Get, Param, Post, Query } from "@nestjs/common";
import { publicCreateReservationSchema } from "@platform/contracts";
import { ReservationsService } from "./reservations.service";

/** Unauthenticated reservation QR APIs (`/r/{token}`). */
@Controller("v1/public/reservations")
export class PublicReservationsController {
  constructor(private readonly reservations: ReservationsService) {}

  @Post()
  create(@Body() body: unknown) {
    return this.reservations.createPublicReservation(publicCreateReservationSchema.parse(body));
  }

  @Get(":reservationToken/status/:reference")
  getStatus(
    @Param("reservationToken") reservationToken: string,
    @Param("reference") reference: string,
  ) {
    return this.reservations.getPublicStatus(reservationToken, reference);
  }

  @Get(":reservationToken")
  getInfo(@Param("reservationToken") reservationToken: string) {
    return this.reservations.getPublicInfo(reservationToken);
  }
}
