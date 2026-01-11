import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { MySwaggerModule } from './swag/my-swagger.module';
import { DocumentBuilder } from '@nestjs/swagger';
import { AppLoggerMiddleware } from './app-logger.midleware';

@Module({
  imports: [
    MySwaggerModule.forRoot({
      path: '/api',
      config: new DocumentBuilder()
        .setTitle('Cats example')
        .setDescription('The cats API description')
        .setVersion('1.0')
        .addTag('cats')
        .build(),
      swaggerOptions: {},
      options: {
        ui: true,
      },
    }),
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(AppLoggerMiddleware).forRoutes('*'); // Apply to all routes
  }
}
