import { provideZoneChangeDetection } from "@angular/core";
import { bootstrapApplication } from "@angular/platform-browser";
import { appConfig } from "./app/app.config";
import { AppComponent } from "./app/app.component";
import { moveServerToHttps } from "./app/services/api-url";
import { runsOnVidaa, takeVidaaSetup } from "./app/services/native/vidaa";
import { offerWebCrypto } from "./app/services/native/vidaaCrypto";

if (runsOnVidaa()) {
  offerWebCrypto();
  takeVidaaSetup();
}
void moveServerToHttps();

bootstrapApplication(AppComponent, {
  ...appConfig,
  providers: [provideZoneChangeDetection({ eventCoalescing: true, runCoalescing: true }), ...appConfig.providers],
}).catch((err) => console.error(err));
