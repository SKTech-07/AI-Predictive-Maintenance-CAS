import { Router, type IRouter } from "express";
import healthRouter from "./health";
import predictRouter from "./predict";
import chatRouter from "./chat";

const router: IRouter = Router();

router.use(healthRouter);
router.use(predictRouter);
router.use(chatRouter);

export default router;
