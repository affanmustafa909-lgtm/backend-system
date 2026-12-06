import { Controller, Get, Param } from "@nestjs/common";
import { MenuService } from "./menu.service";

/** Unauthenticated customer menu — unique QR per restaurant, view-only. */
@Controller("v1/public/menu")
export class PublicMenuController {
  constructor(private readonly menu: MenuService) {}

  @Get(":menuToken")
  getPublicMenu(@Param("menuToken") menuToken: string) {
    return this.menu.getPublicRestaurantMenu(menuToken);
  }
}
