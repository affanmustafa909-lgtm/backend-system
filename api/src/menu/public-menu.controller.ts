import { Controller, Get, Param, Query } from "@nestjs/common";
import { MenuService } from "./menu.service";

/** Unauthenticated customer menu — house QR view-only; `?table=` unlocks guest journey. */
@Controller("v1/public/menu")
export class PublicMenuController {
  constructor(private readonly menu: MenuService) {}

  @Get(":menuToken")
  getPublicMenu(
    @Param("menuToken") menuToken: string,
    @Query("table") tableToken?: string,
  ) {
    return this.menu.getPublicRestaurantMenu(menuToken, tableToken?.trim() || undefined);
  }
}
