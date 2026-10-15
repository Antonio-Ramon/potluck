import {
  CheckCircleOutline,
  CloseCircleOutline,
  DownOutline,
  ExclamationCircleOutline,
  GoogleOutline,
  HomeOutline,
  LogoutOutline,
  ReloadOutline,
  UnorderedListOutline,
  UserDeleteOutline,
} from '@ant-design/icons-angular/icons';

// Ícones da moldura, registrados no app inteiro (provideNzIcons no app.config).
// Os de cada tela ficam no próprio componente lazy (provideNzIconsPatch), para não pesarem no bundle inicial.
// O google é da inicial, mas o "Entrar" do cabeçalho aparece antes de a página carregar.
export const GLOBAL_ICONS = [
  HomeOutline,
  DownOutline,
  UnorderedListOutline,
  LogoutOutline,
  UserDeleteOutline,
  CheckCircleOutline,
  CloseCircleOutline,
  ExclamationCircleOutline,
  ReloadOutline,
  GoogleOutline,
];
