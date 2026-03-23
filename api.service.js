import { ServiceBroker } from "moleculer";
import ApiService from "moleculer-web";
import ZakupkiRSSService from "./dist/zakupki-rss.service.mjs";

const broker = new ServiceBroker({ logger: console });

broker.createService(ZakupkiRSSService);

broker.createService({
  name: "api",
  mixins: [ApiService],
  settings: {
    port: 3001,
    routes: [
      {
        path: "/api",
        aliases: {
          "GET /contracts": "zakupki-rss.searchContractsInfo",
          "GET /orders": "zakupki-rss.searchOrdersInfo",
        },
      },
    ],
  },
});

broker.start();

