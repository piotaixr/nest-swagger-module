import {
  Controller,
  DynamicModule,
  Get,
  Header,
  Inject,
  Module,
  NotFoundException,
  OnModuleInit,
  Provider,
} from '@nestjs/common';
import { InjectableSwaggerScanner } from './injectable-swagger-scanner';
import { HttpAdapterHost } from '@nestjs/core';
import type {
  OpenAPIObject,
  SwaggerCustomOptions,
  SwaggerDocumentOptions,
} from '@nestjs/swagger';
import { ApiExcludeController } from '@nestjs/swagger';
import { dump } from 'js-yaml';
import { assignTwoLevelsDeep } from '@nestjs/swagger/dist/utils/assign-two-levels-deep';
import { SwaggerExplorer } from '@nestjs/swagger/dist/swagger-explorer';
import { SchemaObjectFactory } from '@nestjs/swagger/dist/services/schema-object-factory';
import { ModelPropertiesAccessor } from '@nestjs/swagger/dist/services/model-properties-accessor';
import { SwaggerTypesMapper } from '@nestjs/swagger/dist/services/swagger-types-mapper';
import {
  buildSwaggerHTML,
  buildSwaggerInitJS,
  getSwaggerAssetsAbsoluteFSPath,
} from '@nestjs/swagger/dist/swagger-ui';
import { SwaggerTransformer } from '@nestjs/swagger/dist/swagger-transformer';

type ModuleConfig = {
  config: Omit<OpenAPIObject, 'paths'>;
  swaggerOptions: SwaggerDocumentOptions;
  options: SwaggerCustomOptions;
  path: string;
};
const Document = Symbol('Document');
const SwaggerCustomOptions = Symbol('SwaggerCustomOptions');

function provideSwaggerCustomOptions(options: SwaggerCustomOptions): Provider {
  return { provide: SwaggerCustomOptions, useFactory: () => options };
}

function makeJsonController(path: string) {
  @ApiExcludeController()
  @Controller()
  class JsonController {
    constructor(@Inject(Document) private readonly document: OpenAPIObject) {}

    @Get(`${path}-json`)
    @Header('Content-Type', 'application/json')
    getJson() {
      return JSON.stringify(this.document);
    }
  }

  return JsonController;
}

function makeYamlController(path: string) {
  @ApiExcludeController()
  @Controller()
  class YamlController {
    constructor(@Inject(Document) private readonly document: OpenAPIObject) {}

    @Get(`${path}-yaml`)
    @Header('Content-Type', 'text/yaml')
    getYaml() {
      return dump(this.document, {
        skipInvalid: true,
        noRefs: true,
      });
    }
  }
  return YamlController;
}

function provideDocument(): Provider {
  return {
    provide: Document,
    useFactory(
      config: Omit<OpenAPIObject, 'paths'>,
      options: SwaggerDocumentOptions,
      scanner: InjectableSwaggerScanner,
    ) {
      const document = scanner.scanApplication(options);

      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
      document.components = assignTwoLevelsDeep(
        {},
        config.components,
        document.components,
      );

      return {
        ...config,
        ...document,
      };
    },
    inject: [OpenApiConfig, SwaggerDocumentOptions, InjectableSwaggerScanner],
  };
}

const OpenApiConfig = Symbol('OpenApiConfig');
const SwaggerDocumentOptions = Symbol('SwaggerDocumentOptions');

function provideOpenApiConfig(config: Omit<OpenAPIObject, 'paths'>): Provider {
  return {
    provide: OpenApiConfig,
    useFactory: () => config,
  };
}

function provideSwaggerDocumentOptions(
  options: SwaggerDocumentOptions,
): Provider {
  return {
    provide: SwaggerDocumentOptions,
    useFactory: () => options,
  };
}

function provideSwaggerExplorer(): Provider {
  return {
    provide: SwaggerExplorer,
    useFactory(
      schemaObjectFactory: SchemaObjectFactory,
      httpAdapterHost: HttpAdapterHost,
    ) {
      return new SwaggerExplorer(schemaObjectFactory, {
        httpAdapterType: httpAdapterHost.httpAdapter.getType(),
      });
    },
    inject: [SchemaObjectFactory, HttpAdapterHost],
  };
}

function provideSchemaObjectFactory(): Provider {
  return {
    provide: SchemaObjectFactory,
    useFactory() {
      return new SchemaObjectFactory(
        new ModelPropertiesAccessor(),
        new SwaggerTypesMapper(),
      );
    },
  };
}

function provideSwaggerTransformer(): Provider {
  return {
    provide: SwaggerTransformer,
    useFactory() {
      return new SwaggerTransformer();
    },
  };
}

function makeUiController(path: string) {
  let swaggerUiHtml: string | null;
  let swaggerUiInitJS: string | null;

  @Controller(path)
  @ApiExcludeController()
  class UiController implements OnModuleInit {
    constructor(
      @Inject(Document) private readonly document: OpenAPIObject,
      @Inject(SwaggerCustomOptions)
      private readonly swaggerOptions: SwaggerCustomOptions,
      private readonly httpAdapterHost: HttpAdapterHost,
    ) {}

    onModuleInit() {
      if (this.swaggerOptions.ui) {
        this.httpAdapterHost.httpAdapter.useStaticAssets(
          getSwaggerAssetsAbsoluteFSPath(),
          {
            prefix: path,
          },
        );
      }
    }

    @Get('swagger-ui-init.js')
    @Header('Content-Type', 'application/javascript')
    getUiInit() {
      if (!swaggerUiInitJS) {
        swaggerUiInitJS = buildSwaggerInitJS(
          this.document,
          this.swaggerOptions,
        );
      }

      return swaggerUiInitJS;
    }

    @Get()
    @Get('/index.html')
    @Header('Content-Type', 'text/html')
    getHtml() {
      if (!swaggerUiHtml) {
        swaggerUiHtml = buildSwaggerHTML(`${path}/`, this.swaggerOptions);
      }

      return swaggerUiHtml;
    }

    @Get('/LICENSE')
    getLicense() {
      throw new NotFoundException();
    }
  }

  return UiController;
}

function shouldServe(
  raw: boolean | Array<'json' | 'yaml'> | undefined,
  format: 'json' | 'yaml',
) {
  return raw === true || (Array.isArray(raw) && raw.includes(format));
}

@Module({})
export class MySwaggerModule {
  static forRoot({
    config,
    options,
    swaggerOptions,
    path,
  }: ModuleConfig): DynamicModule {
    return {
      module: MySwaggerModule,
      providers: [
        InjectableSwaggerScanner,
        provideOpenApiConfig(config),
        provideSwaggerDocumentOptions(swaggerOptions),
        provideSwaggerCustomOptions(options),
        provideDocument(),
        provideSwaggerExplorer(),
        provideSchemaObjectFactory(),
        provideSwaggerTransformer(),
      ],
      controllers: [
        ...(shouldServe(options.raw, 'json') ? [makeJsonController(path)] : []),
        ...(shouldServe(options.raw, 'yaml') ? [makeYamlController(path)] : []),
        ...(options.ui ? [makeUiController(path)] : []),
      ],
    };
  }
}
